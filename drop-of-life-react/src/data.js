// App constants (all other data comes from the API)

export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

// Request stages; donorCall only when stock is insufficient
export const REQUEST_FLOW = ['sent', 'searching', 'donorCall', 'reserved', 'preparing', 'onTheWay', 'received', 'transfused'];

// Stock status by days of supply (target = 6 days, NHSBT)
// Excellent >= 5, good 3-5, low 2-3, critical < 2
export function stockStatus(units, target) {
  const days = (units / target) * 6;
  if (days >= 5) return 'excellent';
  if (days >= 3) return 'good';
  if (days >= 2) return 'low';
  return 'critical';
}

// Drop shape path
export const DROP_PATH = 'M12 2C12 2 4 12 4 17a8 8 0 0016 0c0-5-8-15-8-15z';

// Donor response badge colors
export const RESPONSE_TONE = { accepted: 'success', declined: 'danger', no_response: 'neutral' };
