/** Too many at one moment, or too many wrong passwords (docs/LOGIN-LIMITS.md). */
export const limits: Record<string, { uz: string; ru: string }> = {
  "Too many people are logging in at this moment. Your password was not checked. Wait a minute and try again.": { uz: "Hozir juda ko'p odam bir vaqtda kiryapti. Parolingiz hali tekshirilmadi. Bir daqiqa kutib, qayta urinib ko'ring.", ru: "Сейчас входит слишком много людей. Ваш пароль не проверялся. Подождите минуту и попробуйте снова." },
  "Too many people are doing this at the same moment. Nothing was changed. Wait a minute and try again.": { uz: "Buni hozir juda ko'p odam bir vaqtda qilyapti. Hech narsa o'zgarmadi. Bir daqiqa kutib, qayta urinib ko'ring.", ru: "Сейчас это делает слишком много людей. Ничего не изменилось. Подождите минуту и попробуйте снова." },
  "Too many wrong passwords. Wait 15 minutes and try again, or choose “Forgot?”.": { uz: "Parol juda ko'p marta noto'g'ri kiritildi. 15 daqiqa kutib, qayta urinib ko'ring yoki “Unutdingizmi?” tugmasini bosing.", ru: "Слишком много неверных паролей. Подождите 15 минут и попробуйте снова или нажмите «Забыли?»." },
  "This password is too easy to guess. Choose another one.": { uz: "Bu parolni topish juda oson. Boshqasini tanlang.", ru: "Этот пароль слишком легко угадать. Выберите другой." },
};
