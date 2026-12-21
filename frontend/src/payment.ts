export type PaymentMethodId = 'upi' | 'card' | 'cod';

export interface PaymentMethod {
  id: PaymentMethodId;
  label: string;
  sublabel: string;
}

export const PAYMENT_METHODS: PaymentMethod[] = [
  { id: 'upi', label: 'UPI (Demo)', sublabel: 'twiggy@demo' },
  { id: 'card', label: 'Card (Demo)', sublabel: '•••• 4242' },
  { id: 'cod', label: 'Cash on Delivery', sublabel: 'Pay at door' },
];

const KEY = 'twiggy_payment_method';

export function getSavedPaymentMethod(): PaymentMethodId {
  try {
    const val = localStorage.getItem(KEY);
    if (val === 'upi' || val === 'card' || val === 'cod') return val;
  } catch {
    // ignore
  }
  return 'upi';
}

export function setSavedPaymentMethod(id: PaymentMethodId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // ignore
  }
}
