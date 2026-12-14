import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {databaseFixture} from "./database-fixture.mjs";

test("work order completion makes exactly one stock withdrawal and receivable, with atomic failures", async () => {
  const fixture = await databaseFixture();
  const {db, business} = fixture;
  const key = "state:Ordens de Serviço:records";
  const id = "60000000-0000-0000-0000-000000000001";
  const entry = [id, "Reparo", "Manutenção", "2026-12-13", "R$ 1.250,31", "Concluída", "0", "2", "Cliente fictício", "0", "0", "Pessoa fictícia"];
  const draft = [...entry];
  draft[5] = "Aberta";
  const materials = [{id: "fixture", quantity: "2.125"}];
  const complete = (previous, selected = materials) => db.query(
    "select public.complete_work_order($1,$2,$3,$4,$5) as result",
    [business, JSON.stringify(entry), previous ? JSON.stringify(previous) : null,
      {"Vencimento (opcional)": "2026-12-28"}, JSON.stringify(selected)],
  );
  const count = async table => (await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n;
  const state = async stateKey => (await db.query("select value::jsonb as value from public.business_state where business_id=$1 and state_key=$2", [business,stateKey])).rows[0].value;
  try {
    await db.exec("reset role");
    await db.exec(await readFile(new URL("../supabase/migrations/20261213042440_work_order_stock_finance.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../supabase/migrations/20261213051538_work_order_installments.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../supabase/migrations/20261214012221_dated_financial_settlement.sql", import.meta.url), "utf8"));
    await fixture.asUser(fixture.owner);
    await fixture.writeState("gest-stock-records", [["fixture", "Material", "Produto", "10", "", "R$ 3,25", "Ativo", "LOTE", "2099-01-01"]]);
    await fixture.writeState(key, [draft]);
    await assert.rejects(fixture.writeState(key, [entry]), /Use a finalização/);
    await assert.rejects(complete(null), /foi alterada/);
    entry[7] = "13";
    await assert.rejects(complete(draft), /1 a 12 parcelas/);
    entry[7] = "2";
    await assert.rejects(complete(draft, [{id: "fixture", quantity: "11"}]), /Saldo insuficiente/);
    assert.equal(await count("financial_transactions"), 0);
    assert.equal(await count("work_order_completions"), 0);
    assert.equal((await state("gest-stock-records"))[0][3], "10");
    assert.deepEqual((await complete(draft)).rows[0].result, {already_completed: false});
    assert.deepEqual((await complete(draft)).rows[0].result, {already_completed: true});
    assert.equal((await state("gest-stock-records"))[0][3], "7.875");
    assert.equal((await state(key))[0][5], "Concluída");
    assert.equal(await count("work_order_completions"), 1);
    assert.equal(await count("financial_transactions"), 1);
    const ledger = (await db.query("select data from public.financial_transactions where source='work_order'")).rows[0].data;
    assert.equal(ledger.workOrderId, id);
    assert.equal(ledger.grossCents, 125031);
    assert.equal(ledger.directCostCents, 691);
    assert.deepEqual(ledger.installments.map(part => [part.dueDate, part.amountCents]), [
      ["2026-12-28", 62515], ["2027-01-28", 62516],
    ]);
    assert.equal(ledger.installments[0].status, "pending");
    const settle = (part, version, date) => db.query(
      "select public.settle_financial_installment($1,$2,$3,'settle',$4,$5::date) as result",
      [business, ledger.id, ledger.installments[part].id, version, date],
    );
    await assert.rejects(settle(0, 1, "9999-01-01"), /até hoje/);
    const first = (await settle(0, 1, "2020-11-28")).rows[0].result;
    const second = (await settle(1, first.version, "2020-12-28")).rows[0].result;
    const reverted = (await db.query(
      "select public.settle_financial_installment($1,$2,$3,'cancel',$4) as result",
      [business, ledger.id, ledger.installments[1].id, second.version],
    )).rows[0].result.data;
    assert.equal(reverted.installments[0].settledAt, "2020-11-28");
    assert.equal(reverted.installments[1].status, "pending");
    assert.equal(reverted.installments[1].settledAt, undefined);
    assert.equal(reverted.competenceDate, ledger.competenceDate);
    assert.equal(reverted.directCostCents, ledger.directCostCents);
    assert.equal((await state("gest-stock-records"))[0][3], "7.875");
    await assert.rejects(fixture.writeState(key, []), /preserva o histórico/);
    await fixture.asUser(fixture.other);
    assert.equal(await count("work_order_completions"), 0);
    await assert.rejects(complete(draft), /Acesso negado/);
  } finally {
    await db.close();
  }
});
