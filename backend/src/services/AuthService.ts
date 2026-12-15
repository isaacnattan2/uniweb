import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { query } from '../config/database';
import type { DeliveryAddress } from './DeliveryAddress';
import { generateToken } from '../config/jwt';

export class AuthService {
  async register(email: string, password: string, fullName: string, phone: string, userType: string, address?: DeliveryAddress) {
    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = uuidv4();
    
    const insertUser = `INSERT INTO users (id, email, password_hash, full_name, phone, user_type, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'active')
       RETURNING id, email, full_name, user_type`;
    const values = [userId, email, hashedPassword, fullName, phone, userType];
    const result = address ? await query(
      `WITH created AS (${insertUser}), saved AS (
        INSERT INTO customer_addresses (user_id, address) SELECT id, $7::jsonb FROM created
      ) SELECT * FROM created`, [...values, JSON.stringify(address)]
    ) : await query(insertUser, values);

    const user = result.rows[0];
    const token = generateToken({ id: user.id, email: user.email });
    
    return { user, token };
  }

  async login(email: string, password: string) {
    const result = await query("SELECT * FROM users WHERE email = $1 AND status = 'active'", [email]);
    
    if (result.rows.length === 0) {
      throw new Error('User not found');
    }

    const user = result.rows[0];
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    
    if (!isPasswordValid) {
      throw new Error('Invalid password');
    }

    const token = generateToken({ id: user.id, email: user.email });
    return { user: { id: user.id, email: user.email, full_name: user.full_name, user_type: user.user_type }, token };
  }

  async loginWithGoogle(idToken: string) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) throw new Error('Login com Google não está configurado.');

    const ticket = await new OAuth2Client(clientId).verifyIdToken({ idToken, audience: clientId });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new Error('Não foi possível confirmar a conta do Google.');
    }

    const email = payload.email.trim().toLowerCase();
    let result = await query(
      "SELECT id, email, full_name, user_type FROM users WHERE google_sub = $1 AND status = 'active' AND user_type = 'customer'",
      [payload.sub],
    );
    if (result.rows.length === 0) {
      result = await query(
        "UPDATE users SET google_sub = $1 WHERE email = $2 AND status = 'active' AND user_type = 'customer' AND google_sub IS NULL RETURNING id, email, full_name, user_type",
        [payload.sub, email],
      );
    }
    if (result.rows.length === 0) {
      const generatedPassword = await bcrypt.hash(uuidv4(), 10);
      result = await query(
        `INSERT INTO users (id, email, password_hash, full_name, phone, user_type, status, google_sub)
         VALUES ($1, $2, $3, $4, '', 'customer', 'active', $5)
         RETURNING id, email, full_name, user_type`,
        [uuidv4(), email, generatedPassword, payload.name?.trim() || email.split('@')[0], payload.sub],
      );
    }
    const user = result.rows[0];
    const token = generateToken({ id: user.id, email: user.email });
    return { user, token };
  }
}

export default new AuthService();
