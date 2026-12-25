// The public lead form (0089): the three languages say the same things.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FORM_COPY, fill, isFormLang } from "../../src/app/c/[slug]/copy.ts";
import { leadForm } from "../../src/i18n/parts/lead-form.ts";

const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
const flat = (o, at = "") => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[at + k, v]] : flat(v, `${at}${k}.`)));

test("the form has every string in Uzbek, Russian and English, with the same placeholders", () => {
  const en = new Map(flat(FORM_COPY.en));
  for (const l of ["uz", "ru"]) {
    const other = new Map(flat(FORM_COPY[l]));
    assert.deepEqual([...other.keys()].sort(), [...en.keys()].sort());
    for (const [k, v] of other) assert.ok(v.trim() && vars(v) === vars(en.get(k)), `${l}: ${k}`);
  }
});

test("the staff side has Uzbek and Russian, with the same placeholders", () => {
  for (const [k, v] of Object.entries(leadForm)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
});

test("languages and placeholders", () => {
  assert.ok(isFormLang("ru") && !isFormLang("ky") && !isFormLang(["uz"]) && !isFormLang(undefined));
  assert.equal(fill("{n} of {total}", { n: 1, total: 20 }), "1 of 20");
});
