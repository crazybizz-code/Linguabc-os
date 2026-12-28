/** Translations: pay for lessons of an approved month (migration 0096). English keys; both languages in every entry. */
export const latePay: Record<string, { uz: string; ru: string }> = {
  "Lesson of {date} · {group}": { uz: "{date} darsi · {group}", ru: "Урок {date} · {group}" },
  "Lessons of {dates} · {group}": { uz: "Darslar: {dates} · {group}", ru: "Уроки: {dates} · {group}" },
  "Attendance was marked after the payroll for {month} was approved.": {
    uz: "Davomat oylik hisobi ({month}) tasdiqlangandan keyin belgilandi.", ru: "Посещаемость отмечена после утверждения зарплаты ({month})." },
  "Attendance was corrected after the payroll for {month} was approved.": {
    uz: "Davomat oylik hisobi ({month}) tasdiqlangandan keyin tuzatildi.", ru: "Посещаемость исправлена после утверждения зарплаты ({month})." },
  "The lesson was taken back after the payroll for {month} was approved.": {
    uz: "Dars oylik hisobi ({month}) tasdiqlangandan keyin bekor qilindi.", ru: "Урок отменён после утверждения зарплаты ({month})." },
  "This comes from the attendance of an approved month and can't be removed. Correct the attendance, or add a bonus or deduction.": {
    uz: "Bu yozuv tasdiqlangan oyning davomatidan kelib chiqqan, uni o'chirib bo'lmaydi. Davomatni tuzating yoki bonus yoxud ushlab qolish qo'shing.",
    ru: "Эта запись появилась из посещаемости утверждённого месяца, её нельзя удалить. Исправьте посещаемость или добавьте бонус либо удержание." },
};
