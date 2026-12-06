export class AccessExpiredError extends Error {
  constructor() {
    super('Votre accès n’est plus actif. Reconnectez-vous.');
    this.name = 'AccessExpiredError';
  }
}
export function isAccessExpired(error: unknown): error is AccessExpiredError {
  return error instanceof AccessExpiredError;
}
