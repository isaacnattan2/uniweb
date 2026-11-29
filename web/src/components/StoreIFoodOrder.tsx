import type { StoreOrder } from '../services/api';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const timestamp = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const statuses: Record<string, string> = {
  PLACED: 'Recebido', CONFIRMED: 'Confirmado', PREPARATION_STARTED: 'Em preparo',
  READY_TO_PICKUP: 'Pronto para retirada', DISPATCHED: 'Saiu para entrega', CONCLUDED: 'Concluído', CANCELLED: 'Cancelado',
};
const types: Record<string, string> = { DELIVERY: 'Entrega', TAKEOUT: 'Retirada', DINE_IN: 'Consumo no local' };
const methods: Record<string, string> = {
  CREDIT: 'Cartão de crédito', DEBIT: 'Cartão de débito', CASH: 'Dinheiro', PIX: 'Pix', MEAL_VOUCHER: 'Vale-refeição',
};

export function StoreIFoodOrder({ order, open }: { order: StoreOrder; open: boolean }) {
  const data = order.ifood!;
  return (
    <li className="store-order">
      <div>
        <h3>iFood #{order.order_number}{data.isTest && ' (teste)'}</h3>
        {order.created_at && <time dateTime={order.created_at}>{timestamp.format(new Date(order.created_at))}</time>}
      </div>
      <div className="store-order-state">
        <span>{statuses[order.status] ?? order.status}</span>
        {data.orderType && <span>{types[data.orderType] ?? data.orderType}</span>}
        {typeof data.total === 'number' && <strong>{money.format(data.total)}</strong>}
      </div>
      <details open={open || undefined}>
        <summary>Detalhes do pedido</summary>
        {data.customerName && <p>Cliente {data.customerName}</p>}
        <ul>
          {data.items.map((item, index) => <li key={index}>
            {item.quantity} × {item.name}
            {item.observations && <p>{item.observations}</p>}
            {item.options.length > 0 && <ul>{item.options.map((option, optionIndex) =>
              <li key={optionIndex}>{option.quantity} × {option.name}</li>)}</ul>}
          </li>)}
        </ul>
        {data.extraInfo && <p>{data.extraInfo}</p>}
        {data.scheduledFor && Number.isFinite(Date.parse(data.scheduledFor)) &&
          <p>Agendado para {timestamp.format(new Date(data.scheduledFor))}</p>}
        {data.deliveredBy && <p>{data.deliveredBy === 'IFOOD' ? 'Entrega pelo iFood' : 'Entrega pela loja'}</p>}
        {data.address && <p>{data.address}</p>}
        {data.deliveryNotes && <p>{data.deliveryNotes}</p>}
        {data.pickupCode && <p>Código de retirada {data.pickupCode}</p>}
        {data.payments.map((payment, index) => <p key={index}>
          {methods[payment.method] ?? payment.method}
          {payment.cardBrand && ` (${payment.cardBrand})`}
          {typeof payment.value === 'number' && ` · ${money.format(payment.value)}`}
          {typeof payment.prepaid === 'boolean' && (payment.prepaid ? ' · Pago no iFood' : ' · Cobrar no recebimento')}
          {typeof payment.changeFor === 'number' && payment.changeFor > 0 && ` · Troco para ${money.format(payment.changeFor)}`}
        </p>)}
        <p>Confirmação, preparo e cancelamento pelo Gestor de Pedidos do iFood.</p>
      </details>
    </li>
  );
}
