BEGIN;

-- A conta de demonstração pertence ao catálogo e não possui credencial de acesso.
INSERT INTO users (id, email, password_hash, full_name, user_type, status)
VALUES ('52302541-2300-492b-b2f8-484d5a980100', 'catalogo-comida@uniweb.invalid',
        '!', 'Catálogo de demonstração Uni', 'business', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO marketplace_categories (kind, value, label) VALUES
  ('business', 'lanchonete', 'Lanchonete'),
  ('business', 'restaurante', 'Restaurante')
ON CONFLICT (kind, value) DO NOTHING;

INSERT INTO businesses (id, owner_id, slug, name, category, description, logo_url, status) VALUES
  ('52302541-2300-492b-b2f8-484d5a980101', '52302541-2300-492b-b2f8-484d5a980100',
   'uni-demo-chapa-e-pao', 'Chapa & Pão', 'lanchonete',
   'Cardápio de demonstração com hambúrguer artesanal e batatas crocantes.',
   'https://images.pexels.com/photos/1639557/pexels-photo-1639557.jpeg?auto=compress&cs=tinysrgb&w=700', 'active'),
  ('52302541-2300-492b-b2f8-484d5a980102', '52302541-2300-492b-b2f8-484d5a980100',
   'uni-demo-mesa-de-oliva', 'Mesa de Oliva', 'restaurante',
   'Cardápio de demonstração com massas frescas e grelhados.',
   'https://images.pexels.com/photos/675951/pexels-photo-675951.jpeg?auto=compress&cs=tinysrgb&w=700', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO products (id, business_id, slug, name, description, category, price, stock, status) VALUES
  ('52302541-2300-492b-b2f8-484d5a980201', '52302541-2300-492b-b2f8-484d5a980101',
   'burger-da-chapa', 'Burger da Chapa', 'Hambúrguer bovino, cheddar, bacon, alface e tomate no brioche.', 'alimentos', 29.90, 0, 'active'),
  ('52302541-2300-492b-b2f8-484d5a980202', '52302541-2300-492b-b2f8-484d5a980101',
   'batata-crocante', 'Batata Crocante', 'Porção de batatas douradas, sequinhas e crocantes.', 'alimentos', 15.90, 0, 'active'),
  ('52302541-2300-492b-b2f8-484d5a980203', '52302541-2300-492b-b2f8-484d5a980102',
   'espaguete-da-casa', 'Espaguete da Casa', 'Espaguete com tomate-cereja, folhas frescas e queijo.', 'alimentos', 36.90, 0, 'active'),
  ('52302541-2300-492b-b2f8-484d5a980204', '52302541-2300-492b-b2f8-484d5a980102',
   'file-grelhado', 'Filé Grelhado', 'Filé bovino com molho da casa e legumes.', 'alimentos', 54.90, 0, 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO product_images (id, product_id, image_url, order_index) VALUES
  ('52302541-2300-492b-b2f8-484d5a980301', '52302541-2300-492b-b2f8-484d5a980201',
   'https://images.pexels.com/photos/1639557/pexels-photo-1639557.jpeg?auto=compress&cs=tinysrgb&w=700', 0),
  ('52302541-2300-492b-b2f8-484d5a980302', '52302541-2300-492b-b2f8-484d5a980202',
   'https://images.pexels.com/photos/1583884/pexels-photo-1583884.jpeg?auto=compress&cs=tinysrgb&w=700', 0),
  ('52302541-2300-492b-b2f8-484d5a980303', '52302541-2300-492b-b2f8-484d5a980203',
   'https://images.pexels.com/photos/1279330/pexels-photo-1279330.jpeg?auto=compress&cs=tinysrgb&w=700', 0),
  ('52302541-2300-492b-b2f8-484d5a980304', '52302541-2300-492b-b2f8-484d5a980204',
   'https://images.pexels.com/photos/675951/pexels-photo-675951.jpeg?auto=compress&cs=tinysrgb&w=700', 0)
ON CONFLICT (id) DO NOTHING;

COMMIT;
