import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { errorHandler } from './middleware/auth';
import cartRoutes from './routes/cart.routes';
import favoritesRoutes from './routes/favorites.routes';
import authRoutes from './routes/auth.routes';
import businessRoutes from './routes/business.routes';
import productRoutes from './routes/product.routes';
import shopRoutes from './routes/shop.routes';
import orderRoutes from './routes/orders.routes';
import uploadRoutes from './routes/upload.routes';
import adminRoutes from './routes/admin.routes';
import virtualFittingRoutes from './routes/virtualFitting.routes';
import { getDriverAppTheme } from './controllers/DriverAppTheme';
import { getRideAppRelease } from './controllers/RideAppRelease';

const app = express();

if (process.env.RENDER === 'true') app.set('trust proxy', 1);
app.use(helmet());
app.use(cors());
app.use(express.json());

// Serve uploaded files
app.use(
  '/uploads',
  helmet.crossOriginResourcePolicy({ policy: 'cross-origin' }),
  express.static(path.join(__dirname, '../uploads'))
);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/businesses', businessRoutes);
app.use('/api/products', productRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/favorites', favoritesRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/virtual-fitting', virtualFittingRoutes);
app.get('/api/app/theme', (req, res, next) => getDriverAppTheme(req, res).catch(next));
app.get('/api/app/unicorrida/android', (req, res, next) => getRideAppRelease(res, false, req.query.channel === 'preview').catch(next));
app.get('/api/app/unicorrida/android/download', (req, res, next) => getRideAppRelease(res, true, req.query.channel === 'preview').catch(next));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handler
app.use(errorHandler);

export default app;
