// Payme checkout link and the key check on Payme's calls (0066).
import { test } from "node:test";
import assert from "node:assert/strict";
import { paymeAuthMatches, paymeCheckoutUrl } from "../../src/lib/payments/payme.ts";

// everything after the host is the base64 (which may itself contain "/")
const decode = (u) => Buffer.from(u.replace(/^https:\/\/[^/]+\//, ""), "base64").toString("utf8");

test("checkout link: tiyin, account field, language, test vs live", () => {
  const u = paymeCheckoutUrl({ merchantId: "5e730e8e0b852a417aa49ceb", invoiceId: "2c2e284d-9743-421d-a95c-bf06931e82bc",
    amountUzs: 450000, testMode: true, lang: "uz", returnUrl: "https://app.example/parent/payments?paid=1" });
  assert.ok(u.startsWith("https://test.paycom.uz/"));
  const params = decode(u);
  assert.equal(params, "m=5e730e8e0b852a417aa49ceb;ac.invoice_id=2c2e284d-9743-421d-a95c-bf06931e82bc;a=45000000;l=uz;c=https://app.example/parent/payments?paid=1");
  const live = paymeCheckoutUrl({ merchantId: "5e730e8e0b852a417aa49ceb", invoiceId: "x", amountUzs: 1, testMode: false, lang: "ru", returnUrl: "r" });
  assert.ok(live.startsWith("https://checkout.paycom.uz/"));
  assert.match(decode(live), /;a=100;l=ru;/);
  assert.match(decode(paymeCheckoutUrl({ merchantId: "m", invoiceId: "x", amountUzs: 1, testMode: true, lang: "de", returnUrl: "r" })), /;l=uz;/);
});

test("Payme's key: Basic auth with login Paycom, nothing else", () => {
  const b = (s) => "Basic " + Buffer.from(s).toString("base64");
  assert.equal(paymeAuthMatches(b("Paycom:secret-key-1"), "secret-key-1"), true);
  assert.equal(paymeAuthMatches(b("Paycom:secret-key-2"), "secret-key-1"), false);
  assert.equal(paymeAuthMatches(b("Other:secret-key-1"), "secret-key-1"), false);
  assert.equal(paymeAuthMatches(b("Paycom:secret-key-1x"), "secret-key-1"), false);
  assert.equal(paymeAuthMatches("Bearer abc", "secret-key-1"), false);
  assert.equal(paymeAuthMatches(null, "secret-key-1"), false);
});
