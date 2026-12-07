import { eq } from "drizzle-orm";
import type { Tx } from "../../infra/db/context.js";
import { appointments, barbers } from "../../infra/db/schema/index.js";
import { errors } from "../../shared/errors.js";

type NewAppointment = typeof appointments.$inferInsert;

/**
 * Único caminho para gravar um agendamento (ADR-038). Deve rodar dentro de withDbContext.
 *
 * Primeiro trava a linha do barbeiro (`FOR NO KEY UPDATE`): reservas do mesmo barbeiro entram
 * em fila e nunca ficam "em andamento" ao mesmo tempo. Sem isso, inserções simultâneas na
 * constraint de exclusão esperam umas pelas outras e o Postgres resolve por impasse (40P01),
 * um a cada segundo — visto no CI: 30 tentativas, 14 impasses e 16 tempos esgotados.
 * Com a fila, a segunda reserva já encontra a primeira confirmada e recebe 23P01 na hora.
 *
 * `appointments_no_overlap` continua sendo a garantia final; esta trava só organiza a espera.
 * `FOR NO KEY UPDATE` não bloqueia as verificações de chave estrangeira de outras tabelas.
 */
export async function insertAppointment(tx: Tx, values: NewAppointment) {
  const [barber] = await tx
    .select({ id: barbers.id })
    .from(barbers)
    .where(eq(barbers.id, values.barberId))
    .for("no key update");
  // RLS: barbeiro de outra barbearia não aparece aqui.
  if (!barber) throw errors.notFound("Profissional não encontrado");
  return tx.insert(appointments).values(values).returning();
}

/**
 * Remarcar (ADR-055): mesmo cuidado de `insertAppointment` — trava o profissional de destino antes
 * de mudar o horário, para remarcações e reservas simultâneas entrarem na mesma fila.
 * Sobreposição → 23P01 → 409 SLOT_UNAVAILABLE.
 */
export async function moveAppointment(
  tx: Tx,
  id: string,
  values: { barberId: string; startsAt: Date; endsAt: Date; blockedUntil: Date; rescheduledAt: Date },
) {
  const [barber] = await tx.select({ id: barbers.id }).from(barbers).where(eq(barbers.id, values.barberId)).for("no key update");
  if (!barber) throw errors.notFound("Profissional não encontrado");
  return tx
    .update(appointments)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(appointments.id, id))
    .returning();
}
