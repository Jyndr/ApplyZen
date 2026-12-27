// Keep these aliases narrow. A longer prompt may refer to a third party or a different address.
export const localizedContactToken = /\b(?:pr[eé]nom|vorname|nachname|nom\s+de\s+famille|apellidos?|nombre\s+completo|courriel|correo\s+electr[oó]nico)\b/i;

export function localizedContact(text: string) {
  if (/^(?:pr[eé]nom|vorname)$/i.test(text)) return 'firstName';
  if (/^(?:nachname|nom de famille|apellidos?)$/i.test(text)) return 'lastName';
  if (/^nombre completo$/i.test(text)) return 'fullName';
  if (/^(?:(?:adresse (?:de )?)?courriel|correo electr[oó]nico(?: personal)?)$/i.test(text)) return 'email';
}
