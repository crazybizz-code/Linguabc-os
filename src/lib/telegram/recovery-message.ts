/** What the bot sends a student who gets a new password (plain text). Pure, for the tests. */
export const recoveryMessage = (link: string) => [
  "🔑 Jamy: yangi parol tanlash uchun havola. 15 daqiqa davomida bir marta ishlaydi. Uni hech kimga, markaz xodimlariga ham yubormang. Agar siz so‘ramagan bo‘lsangiz, ochmang.",
  "🔑 Jamy: ссылка для выбора нового пароля. Работает один раз в течение 15 минут. Не пересылайте её никому, даже сотрудникам центра. Если вы её не просили, не открывайте.",
  link,
].join("\n\n");
