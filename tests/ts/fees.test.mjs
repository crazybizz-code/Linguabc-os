// Fee fields on the enrolment form: the preview and the server read them the same way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { monthlyAmount, parseDiscount, parseDueDay, parseFee } from "../../src/lib/fees.ts";

test("fee: empty means the course fee, 0 is a real fee", () => {
  assert.equal(parseFee(""), null);
  assert.equal(parseFee("0"), 0);
  assert.equal(parseFee("450 000"), 450000);
  assert.equal(parseFee("450,000"), 450000);
  assert.equal(parseFee("450.000"), 450000);
  assert.equal(parseFee("45.5"), "invalid");
  assert.equal(parseFee("-1"), "invalid");
});

test("discount: comma decimals, 0 to 100", () => {
  assert.equal(parseDiscount(""), 0);
  assert.equal(parseDiscount("12,5"), 12.5);
  assert.equal(parseDiscount("100"), 100);
  assert.equal(parseDiscount("101"), "invalid");
  assert.equal(parseDiscount("abc"), "invalid");
});

test("due day: 1 to 28, nothing silently replaced", () => {
  assert.equal(parseDueDay("5"), 5);
  assert.equal(parseDueDay("0"), "invalid");
  assert.equal(parseDueDay("31"), "invalid");
  assert.equal(parseDueDay(""), "invalid");
});

test("amount rounds like the database", () => {
  assert.equal(monthlyAmount(400000, 25), 300000);
  assert.equal(monthlyAmount(0, 0), 0);
  assert.equal(monthlyAmount(333333, 12.5), 291666);
  // float maths gave 20962 here; Postgres round() gives 20963
  assert.equal(monthlyAmount(25000, 16.15), 20963);
  assert.equal(monthlyAmount(25000, 16.21), 20948);
  assert.equal(monthlyAmount(1, 50), 1);
});
