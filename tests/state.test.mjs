import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateStats,
  completeness,
  createProduct,
  createRevisionDraft,
  deleteDraftProduct,
  hasReadableText,
  transitionProduct,
  updateProduct,
  validateProduct,
} from "../state.js";

const validInput = {
  sku: "SKU-TEST-001",
  name: "测试陶瓷保温杯",
  category: "家居生活",
  price: 99,
  stock: 20,
  supplier: "森屿测试供应商",
  description: "这是一段满足二十个字要求的商品资料说明，包含材质规格、安全说明与一年质保售后。",
};

test("creates a draft with an audit trail and 100% completeness", () => {
  const product = createProduct(validInput, {
    id: "p-1",
    now: "2026-12-17T09:00:00.000Z",
    actor: "王嘉铭",
  });
  assert.equal(product.status, "draft");
  assert.equal(product.history.length, 1);
  assert.equal(completeness(product), 100);
  assert.deepEqual(validateProduct(product), {});
});

test("rejects empty price and stock instead of silently defaulting to 0", () => {
  const product = createProduct(
    { ...validInput, price: "", stock: "" },
    { id: "p-empty-num" },
  );
  const errors = validateProduct(product);
  assert.match(errors.price, /销售价格/);
  assert.match(errors.stock, /上架库存/);
  assert.ok(completeness(product) < 100);
});

test("rejects negative price and non-integer stock", () => {
  const product = createProduct(
    { ...validInput, price: -5, stock: 2.5 },
    { id: "p-neg" },
  );
  const errors = validateProduct(product);
  assert.match(errors.price, /不能小于 0/);
  assert.match(errors.stock, /0 或正整数/);
});

test("blocks garbled pure-symbol name and supplier (fixes peer defect D3)", () => {
  assert.equal(hasReadableText("!!!@@@###", 2), false);
  const product = createProduct(
    { ...validInput, name: "!!!@@@###", supplier: "@@@###" },
    { id: "p-garbled" },
  );
  const errors = validateProduct(product);
  assert.match(errors.name, /纯符号乱码/);
  assert.match(errors.supplier, /纯符号或乱码/);
});

test("blocks overlong description > 1000 chars (fixes peer defect D4)", () => {
  const product = createProduct(
    { ...validInput, description: "商".repeat(1205) },
    { id: "p-long" },
  );
  const errors = validateProduct(product);
  assert.match(errors.description, /不能超过 1000 个字/);
  assert.throws(() => transitionProduct(product, "pending"), /不能超过 1000 个字/);
});

test("blocks prohibited advertising words and duplicate SKU", () => {
  const first = createProduct(validInput, { id: "p-dup-1" });
  const second = createProduct(
    { ...validInput, description: "全网第一品质，100%根治各种痛点，满足二十个字长度要求。" },
    { id: "p-dup-2" },
  );
  const errors = validateProduct(second, [first]);
  assert.match(errors.sku, /已存在/);
  assert.match(errors.description, /违禁绝对化宣传词/);
});

test("completeness matches validateProduct on 1-char product name", () => {
  const product = createProduct({ ...validInput, name: "杯" }, { id: "p-short-name" });
  assert.ok(completeness(product) < 100);
  assert.match(validateProduct(product).name, /至少需要 2 个字/);
});

test("enforces rejection reason >= 6 chars and role boundaries", () => {
  const draft = createProduct(validInput, { id: "p-role" });
  assert.throws(
    () => transitionProduct(draft, "pending", { role: "reviewer" }),
    /运营/,
  );
  const pending = transitionProduct(draft, "pending", { role: "operations" });
  assert.throws(
    () => transitionProduct(pending, "approved", { role: "operations" }),
    /审核/,
  );
  assert.throws(
    () => transitionProduct(pending, "rejected", { role: "reviewer", reason: "太短" }),
    /至少 6 个字/,
  );
});

test("supports full lifecycle: submission, rejection, correction, approval, and revision draft", () => {
  const draft = createProduct(validInput, { id: "p-3", now: "2026-12-17T09:00:00.000Z" });
  const pending = transitionProduct(draft, "pending", {
    now: "2026-12-17T09:05:00.000Z",
    role: "operations",
  });
  assert.throws(() => updateProduct(pending, validInput, { role: "operations" }), /待审核商品不能修改/);

  const rejected = transitionProduct(pending, "rejected", {
    now: "2026-12-17T09:10:00.000Z",
    reason: "请补充更清晰的产品资质与售后规则说明",
    actor: "审核员",
    role: "reviewer",
  });
  const corrected = updateProduct(
    rejected,
    {
      ...validInput,
      description: "已补充完整的产品材料、使用说明、质保期限、交付范围和售后规则，满足重新提交要求。",
    },
    { role: "operations" },
  );
  const resubmitted = transitionProduct(corrected, "pending", { role: "operations" });
  const approved = transitionProduct(resubmitted, "approved", {
    actor: "审核员",
    role: "reviewer",
  });

  assert.equal(approved.status, "approved");
  assert.equal(approved.history.at(-1).action, "审核通过");
  assert.throws(() => updateProduct(approved, validInput, { role: "operations" }), /已通过商品已锁定/);
  assert.throws(() => transitionProduct(approved, "rejected", { reason: "尝试逆转已通过商品状态" }), /不能从/);

  const revision = createRevisionDraft(approved, { existingProducts: [approved] });
  assert.equal(revision.status, "draft");
  assert.equal(revision.sku, "SKU-TEST-001-V2");
});

test("allows deleting draft only and calculates stats including rejected", () => {
  const draft = createProduct(validInput, { id: "d-1" });
  const pending = transitionProduct(createProduct({ ...validInput, sku: "SKU-2" }, { id: "d-2" }), "pending");
  assert.throws(() => deleteDraftProduct([draft, pending], "d-2", { role: "operations" }), /仅草稿状态/);
  const remaining = deleteDraftProduct([draft, pending], "d-1", { role: "operations" });
  assert.equal(remaining.length, 1);

  const stats = calculateStats([
    { status: "draft", stock: 0 },
    { status: "pending", stock: 8 },
    { status: "approved", stock: 12 },
    { status: "approved", stock: 20 },
    { status: "rejected", stock: 50 },
  ]);
  assert.deepEqual(stats, {
    total: 5,
    draft: 1,
    pending: 1,
    approved: 2,
    rejected: 1,
    inventory: 32,
  });
});
