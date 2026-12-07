/** "+5511988887777" → "11 98888-7777" (exibição de telefones brasileiros). */
export function phoneToDisplay(e164: string | null): string {
  if (!e164) return "";
  const d = e164.replace(/^\+55/, "").replace(/\D/g, "");
  if (d.length === 11) return `${d.slice(0, 2)} ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 2)} ${d.slice(2, 6)}-${d.slice(6)}`;
  return e164;
}

/** "11 98888-7777" → "+5511988887777"; vazio → null; inválido → undefined. */
export function phoneFromInput(text: string): string | null | undefined {
  const d = text.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (!d) return null;
  if (d.length < 10 || d.length > 11) return undefined;
  return `+55${d}`;
}

/** "01310100" → "01310-100" */
export function cepToDisplay(cep: string | null): string {
  if (!cep) return "";
  return cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;
}

/** Minutos em texto curto: 90 → "1 h 30 min", 1440 → "1 dia". */
export function minutesLabel(min: number): string {
  if (min === 0) return "sem mínimo";
  if (min % 1440 === 0) return min === 1440 ? "1 dia" : `${min / 1440} dias`;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Aniversário: "1990-05-20" → "20/05/1990"; ano 1904 (sem ano) → "20/05". */
export function birthToDisplay(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return y === "1904" ? `${d}/${m}` : `${d}/${m}/${y}`;
}

/** "20/05/1990" → "1990-05-20"; "20/05" → "1904-05-20" (sem ano); vazio → null; inválido → undefined. */
export function birthFromInput(text: string): string | null | undefined {
  const t = text.trim();
  if (!t) return null;
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(t);
  if (!m) return undefined;
  const iso = `${m[3] ?? "1904"}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return undefined;
  return iso;
}

/** Máscara enquanto digita: "2005199" → "20/05/199". */
export function maskBirth(text: string): string {
  const d = text.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
}
