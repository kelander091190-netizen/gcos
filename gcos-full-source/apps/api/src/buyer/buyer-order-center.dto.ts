/** Safe order-centre projection. No access credential, token hash or internal id. */
export interface BuyerOrderCenterItem {
  order_no: string;
  status: 'pending_payment' | 'paid' | 'cancelled' | 'payment_failed' | string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  is_mock_payment: boolean;
  paid_at: string | null;
  created_at: string;
}

export interface BuyerOrderCenterView {
  items: BuyerOrderCenterItem[];
  requestId: string;
}
