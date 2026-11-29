# Backend - Uniweb E-commerce

API REST com Express + TypeScript + PostgreSQL.

## Setup

```bash
npm install
npm run dev
```

Roda em `http://localhost:3000`

## 📡 Endpoints

```
POST   /api/auth/register
POST   /api/auth/login
POST   /api/businesses
GET    /api/businesses/my-businesses
GET    /api/businesses/:id
PUT    /api/businesses/:id
POST   /api/products
GET    /api/products/business/:businessId
GET    /api/products/:id
PUT    /api/products/:id
DELETE /api/products/:id
```

## 🔧 .env

```
DATABASE_URL=postgresql://...
NODE_ENV=development
PORT=3000
JWT_SECRET=secret-key
JWT_EXPIRE=7d
AWS_ENDPOINT_URL_S3=https://YOUR-BRANCH.storage.example.com
AWS_REGION=us-east-2
AWS_ACCESS_KEY_ID=your-storage-access-key
AWS_SECRET_ACCESS_KEY=your-storage-secret-key
NEON_STORAGE_BUCKET=uniweb-product-images
```

As variáveis `AWS_*` são credenciais do Neon Object Storage para o bucket público de fotos de produtos. Configure-as somente no backend, inclusive nas variáveis de ambiente do Render. Os novos uploads vão para o bucket; imagens antigas em `/uploads` não são migradas automaticamente.

## 📁 Estrutura

- `src/config/` - Database, JWT
- `src/controllers/` - Lógica de negócio
- `src/services/` - Operações de BD
- `src/routes/` - Endpoints
- `src/middleware/` - Auth, Error handler

## 🏗️ Build

```bash
npm run build
npm start
```

---

**Status**: ✅ Pronto | **Port**: 3000

## Checkout Asaas em desenvolvimento

1. Aplique `migrations/add_asaas_checkout.sql` com uma conexão direta ao banco de desenvolvimento.
2. No `.env` do backend, preencha `ASAAS_API_KEY` com a chave do Sandbox. Mantenha `ASAAS_API_URL=https://api-sandbox.asaas.com/v3` e aponte `ASAAS_RETURN_ORIGIN` para o endereço do frontend, por exemplo `https://uniweb-front.onrender.com`.
3. No painel Sandbox, configure o webhook com uma URL HTTPS pública que chegue ao backend em `/api/orders/asaas/webhook`. Escolha envio sequencial e os eventos `CHECKOUT_PAID`, `CHECKOUT_CANCELED` e `CHECKOUT_EXPIRED`. Use o mesmo token em `ASAAS_WEBHOOK_TOKEN` e no campo de autenticação do Asaas.
4. Reinicie o backend e finalize uma compra fictícia. Use os cartões de teste do Sandbox. O pedido aparece como pago após o webhook, e uma sessão cancelada ou expirada devolve os itens ao estoque.

O checkout hospedado aceita Pix e cartão em até 3 parcelas sem juros. Um carrinho com várias lojas gera um pedido por loja e uma cobrança única na conta Asaas configurada. Os repasses aos lojistas precisam de uma integração de split.

## Entregas disponíveis para o UniEntregador

`GET /api/orders/available-deliveries?limit=20&offset=0`

Envie `Authorization: Bearer <token do entregador>` com o JWT do login Uniweb. A consulta lista pedidos pagos para entrega local, com entrega pendente e sem entregador atribuído, do mais antigo ao mais recente. `limit` aceita de 1 a 50 registros.

O retorno contém `items` e `nextOffset` (nulo na última página). Cada item contém `orderId`, `orderNumber`, `createdAt`, `pickup` com os dados da loja, `destinationArea` com cidade/UF quando disponível, e `deliveryFee` com a taxa de entrega registrada, como decimal em reais ou `null` quando ainda não definida. O endereço completo do cliente fica fora da listagem.

## Download do UniEntregador

No serviço do backend no Render, defina `DRIVER_APP_DOWNLOAD_URL` com a URL HTTPS do APK. A área `/driver` do Uniweb usa essa URL depois do login. Para trocar o arquivo, atualize a variável no backend. Se ela estiver vazia ou inválida, a área do entregador mostra que o download está indisponível.

## Saques Asaas dos lojistas

Em **Minhas Lojas → Gerenciar → Saques Asaas**, o lojista consulta saldo e histórico da conta Asaas dedicada à loja. No backend, configure uma variável por loja no formato `ASAAS_STORE_API_KEY_<ID_DA_LOJA>__<ID_DO_LOJISTA>`. Use os UUIDs da loja e do lojista em minúsculo, substituindo cada hífen por um underscore. Separe os dois IDs com dois underscores. Se a loja trocar de titular, revise o vínculo antes de criar a variável para o novo lojista. Use apenas uma conta exclusiva daquela loja. A chave fica nas variáveis do backend no Render.

Por padrão, a consulta usa o Sandbox. Para consultar contas de produção, configure `ASAAS_STORE_API_URL=https://api.asaas.com/v3` e use as chaves desse ambiente. Essa configuração é independente do checkout. Os recebimentos feitos na conta da plataforma só aparecem numa conta da loja depois de um repasse ou split efetivamente realizado para ela. O painel consulta o Asaas sem iniciar transferências.

### Cadastro de subconta no Sandbox

Solicite ao suporte Asaas a liberação do fluxo BaaS no Sandbox da conta-pai CNPJ. Aplique `migrations/add_asaas_store_accounts.sql` na branch de teste do banco. Configure `ASAAS_API_KEY` com a chave da conta-pai Sandbox, `ASAAS_STORE_SANDBOX_ONBOARDING=true` e `ASAAS_STORE_KEY_ENCRYPTION` com 32 bytes em Base64. Gere o valor localmente com `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` e guarde-o nas variáveis secretas do backend. Preserve a mesma chave de criptografia entre deploys.

O lojista abre **Minhas Lojas → Gerenciar → Saques Asaas → Ativar conta de teste**. Depois da criação, aguarda pelo menos 15 segundos e clica em **Atualizar consulta** para verificar a situação ou abrir o link de documentos fornecido pelo Asaas. A subconta aprovada passa a alimentar saldo e histórico sem configuração de chave por loja. Se um envio tiver resultado incerto, confira a subconta na conta-pai antes de liberar uma nova tentativa para evitar duplicação.

Para validar saldo e histórico nesta etapa, gere saldo e simule uma transferência no Sandbox da subconta. O checkout ainda recebe na conta da plataforma. O split e a solicitação de saque pelo Uniweb dependem da configuração do repasse e do destino bancário.

### Subcontas dos entregadores no Sandbox

Aplique `migrations/add_asaas_driver_accounts.sql` no banco de teste. O fluxo usa a mesma conta-pai, configuração do Sandbox e chave de criptografia do cadastro de lojistas. No Uniweb, o entregador acessa **Meu cadastro de entregador → Recebimentos e saques Asaas** para criar a subconta e consultar o cadastro. Em **Admin → Entregadores → Cadastro Asaas**, o administrador consulta a situação e pode simular a aprovação de uma subconta de teste.

O cadastro disponibiliza o `wallet_id` do entregador para a futura integração de repasses. A criação da subconta não inicia nenhuma transferência de ganhos.

### Split Pix e repasse de entregas no Sandbox

Depois de `add_business_platform_fee.sql`, aplique `add_asaas_split_conditions.sql` no banco de teste. Habilite Split na conta-pai Sandbox e confirme que o Pix da conta funciona. A loja e o entregador precisam de subcontas aprovadas.

1. Em **Admin → Simulador de split**, selecione Pix, configure a regra e use **Aplicar condição** para escolher uma loja. A condição Pix e o percentual da taxa da plataforma são salvos para compras futuras. Valores absolutos de split só devem ser preenchidos se a intenção for reutilizá-los nos próximos pedidos da loja.
2. Compre como cliente nessa loja, faça o pagamento de teste e conclua a entrega com o entregador. O split da loja é enviado na criação do checkout e só é liquidado pelo Asaas após recebimento.
3. No painel de repasses Pix do simulador, clique em **Liberar repasse**. O backend consulta a cobrança e o split da loja, verifica o saldo e pode transferir apenas o ganho registrado para quem concluiu a entrega. Resultado incerto fica em revisão. A referência na conta Asaas é `uniweb-entrega-<ID_DO_PEDIDO>`.
4. Confira os saldos reais de Sandbox no painel do admin e nas áreas de saques da loja e do entregador. O saldo da plataforma é o saldo agregado da conta-pai. A tabela do pedido mostra quanto ela retém naquela operação.

O checkout aplica condições somente a pedidos Pix de uma loja. Cartão permanece para simulação nesta etapa. A aplicação de condições e a liberação de repasses são restritas ao Sandbox.

### Condições de split no cartão

Aplique também `migrations/add_asaas_card_split_condition.sql` e `migrations/add_business_card_payment_configured.sql`. O simulador salva condições independentes para Pix e cartão em cada loja. O checkout usa o limite definido em **Pagamentos**. Se o cartão ou o limite ainda não tiver confirmação, o admin pode autorizar explicitamente o limite simulado ao aplicar a condição. Para um limite de 1x, selecione fixo ou percentual. Para limites acima de 1x, selecione percentual. A projeção para a loja usa a maior tarifa das opções oferecidas pelo limite cadastrado. O Asaas efetiva cada split percentual sobre o líquido da respectiva parcela.

No teste de cartão, o repasse manual ao entregador é liberado no Sandbox após o recebimento de todas as parcelas e a confirmação dos splits correspondentes. Aprovação do pagamento e crédito em saldo são etapas distintas.

## Recebimento de pedidos do iFood

1. Aplique `migrations/add_ifood_integration.sql` por uma conexão direta ao Postgres no ambiente de teste antes de publicar a atualização em produção.
2. Configure `IFOOD_CREDENTIAL_ENCRYPTION_KEY` como segredo do backend. Gere 32 bytes em Base64 com `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Preserve a chave entre deploys para que o backend possa ler as credenciais já cadastradas.
3. Use um aplicativo centralizado no Portal do Desenvolvedor iFood com acesso a eventos e detalhes de pedidos da categoria FOOD. Solicite acesso ao Merchant ID da loja. Para lojas de produção, use um aplicativo homologado e aguarde a aprovação da loja no Portal do Parceiro.
4. No UniWeb, abra **Admin → Lojistas → loja → Gerenciar → Integrações**. No formulário **iFood**, preencha **Merchant ID**, **Client ID** e **Client Secret**, marque **Receber pedidos do iFood** e salve. O backend obtém e renova o token automaticamente. Reabra a aba após a primeira sincronização para conferir o horário ou um erro de acesso.
5. Gere um pedido de teste no iFood e confira o registro em **Minhas lojas → loja → Pedidos**. Os pedidos do iFood são identificados pela origem e recebem atualizações de status. A confirmação, o preparo e o cancelamento são operados pelo Gestor de Pedidos do iFood. O recebimento pela Uni não envia sinal de abertura ao iFood.

O escopo desta integração é receber e exibir pedidos FOOD. A homologação para operar todo o ciclo de pedidos dentro da Uni também exige ações de confirmação, cancelamento e despacho na API do iFood.

[Autorização de lojas no Portal do Desenvolvedor](https://developer.ifood.com.br/en-US/docs/getting-started/first-steps/request-access) · [Critérios de homologação de pedidos](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/homologation)
