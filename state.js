/**
 * 商审台核心业务状态与确定性审核规则模块（纯函数，支持 Node.js 与浏览器双端运行）。
 */

export const MAX_NAME_LENGTH = 60;
export const MAX_SKU_LENGTH = 32;
export const MAX_SUPPLIER_LENGTH = 40;
export const MAX_DESCRIPTION_LENGTH = 1000;
export const MIN_DESCRIPTION_LENGTH = 20;
export const MIN_REJECTION_REASON_LENGTH = 6;

export const STATUS_META = {
  draft: { label: "草稿", tone: "neutral", description: "资料仍在编辑" },
  pending: { label: "待审核", tone: "warning", description: "等待审核人员处理" },
  approved: { label: "已通过", tone: "success", description: "资料已审核通过" },
  rejected: { label: "已驳回", tone: "danger", description: "需要修改后重新提交" },
};

export const CATEGORY_META = {
  家居生活: { short: "家居", accent: "#e96f51", wash: "#f9ddd4" },
  数码配件: { short: "数码", accent: "#267a78", wash: "#d8ebe8" },
  食品饮料: { short: "食品", accent: "#b7791f", wash: "#f5ead2" },
  美妆个护: { short: "美妆", accent: "#a64d72", wash: "#f2dee7" },
  办公文具: { short: "办公", accent: "#5169a8", wash: "#e1e6f6" },
};

export const PROHIBITED_AD_WORDS = [
  "全网第一",
  "销量第一",
  "100%根治",
  "包治百病",
  "国家级",
  "最高级",
  "绝对有效",
];

// 合法状态流转白名单：确保“已通过”永久锁定、驳回必须重提后才能再审
const TRANSITIONS = {
  draft: new Set(["pending"]),
  rejected: new Set(["pending"]),
  pending: new Set(["approved", "rejected"]),
  approved: new Set([]),
};

/**
 * 统计字符串中的有效可读字符（中文、英文字母、数字），用于拦截纯符号乱码。
 * 入参：value 待检查文本；minChars 最低有效字符数。
 * 出参：满足要求返回 true，否则返回 false。
 * 失败行为：空值安全返回 false。
 */
export function hasReadableText(value, minChars = 2) {
  const matches = String(value ?? "").match(/[\u4e00-\u9fffA-Za-z0-9]/g);
  return Boolean(matches && matches.length >= minChars);
}

/**
 * 解析表单数字字段：空字符串返回 null，避免必填价格/库存留空时静默变成 0。
 * 入参：raw 原始输入值。
 * 出参：有效数字返回 number，留空返回 null，非法文本返回 NaN。
 * 失败行为：不抛异常。
 */
export function parseOptionalNumber(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : Number.NaN;
}

/**
 * 创建新的商品草稿对象并初始化审计时间线。
 * 入参：input 表单字段对象；options 可选 id、now、actor。
 * 出参：状态为 draft 的标准商品对象。
 * 失败行为：缺失可选字段时使用安全默认值，不抛异常。
 */
export function createProduct(input, options = {}) {
  const now = options.now || new Date().toISOString();
  const id =
    options.id ||
    `product-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    sku: String(input.sku || "").trim(),
    name: String(input.name || "").trim(),
    category: String(input.category || "家居生活").trim(),
    price: parseOptionalNumber(input.price),
    stock: parseOptionalNumber(input.stock),
    supplier: String(input.supplier || "").trim(),
    description: String(input.description || "").trim(),
    imageData: String(input.imageData || ""),
    status: "draft",
    createdAt: now,
    updatedAt: now,
    submittedAt: null,
    reviewedAt: null,
    reviewer: null,
    rejectionReason: "",
    history: [
      {
        at: now,
        action: "创建商品资料",
        actor: options.actor || "王嘉铭",
        note: "已保存为草稿",
      },
    ],
  };
}

/**
 * 更新草稿或已驳回状态的商品资料；待审核与已通过商品禁止直接修改。
 * 入参：product 原商品；input 新字段；options 可选 now、actor、role。
 * 出参：更新后的新商品对象（不可变更新）。
 * 失败行为：状态锁定或角色越权时抛出 Error。
 */
export function updateProduct(product, input, options = {}) {
  // 权限校验：仅运营身份可修改商品资料，避免审核员越权篡改商家提报内容
  if (options.role && options.role !== "operations") {
    throw new Error("当前为审核身份，仅运营人员可编辑商品资料");
  }
  // 状态锁定：待审核商品禁止修改，避免审看对象与提交快照不一致
  if (product.status === "pending") {
    throw new Error("待审核商品不能修改，请等待审核结果");
  }
  // 终态锁定：已通过商品不可直接覆盖，必须走新建变更草稿流程
  if (product.status === "approved") {
    throw new Error("已通过商品已锁定，请点击“新建变更草稿”重新提审");
  }

  const now = options.now || new Date().toISOString();
  const nextImage =
    input.imageData === undefined ? String(product.imageData ?? "") : String(input.imageData ?? "");
  const note = product.status === "rejected" ? "已按驳回意见修改，待重新提交" : "已保存草稿";

  return {
    ...product,
    sku: String(input.sku || "").trim(),
    name: String(input.name || "").trim(),
    category: String(input.category || "家居生活").trim(),
    price: parseOptionalNumber(input.price),
    stock: parseOptionalNumber(input.stock),
    supplier: String(input.supplier || "").trim(),
    description: String(input.description || "").trim(),
    imageData: nextImage,
    updatedAt: now,
    history: [
      ...product.history,
      {
        at: now,
        action: "更新商品资料",
        actor: options.actor || "王嘉铭",
        note,
      },
    ],
  };
}

/**
 * 基于已通过并锁定的商品创建一条新的变更草稿，保证原上线记录留痕不被覆盖。
 * 入参：product 已通过商品；options 可选 id、now、actor、existingProducts。
 * 出参：新的 draft 状态商品对象。
 * 失败行为：非已通过商品调用时抛出 Error。
 */
export function createRevisionDraft(product, options = {}) {
  if (product.status !== "approved") {
    throw new Error("仅已通过锁定的商品需要新建变更草稿");
  }
  const now = options.now || new Date().toISOString();
  const existingSkus = new Set(
    (options.existingProducts || []).map((item) => String(item.sku || "").toUpperCase()),
  );
  let seq = 2;
  const baseSku = String(product.sku || "SKU").replace(/-V\d+$/i, "");
  let nextSku = `${baseSku}-V${seq}`;
  while (existingSkus.has(nextSku.toUpperCase()) && seq < 99) {
    seq += 1;
    nextSku = `${baseSku}-V${seq}`;
  }

  return createProduct(
    {
      sku: nextSku,
      name: `${product.name}（变更版）`,
      category: product.category,
      price: product.price,
      stock: product.stock,
      supplier: product.supplier,
      description: product.description,
      imageData: product.imageData,
    },
    {
      id: options.id,
      now,
      actor: options.actor || "王嘉铭",
    },
  );
}

/**
 * 删除草稿商品（仅允许删除未进入审核流转的草稿，保证已提审记录可追溯）。
 * 入参：products 商品列表；id 目标商品 ID；options 可选 role。
 * 出参：移除目标后的新商品数组。
 * 失败行为：商品不存在、非草稿状态或角色越权时抛出 Error。
 */
export function deleteDraftProduct(products, id, options = {}) {
  if (options.role && options.role !== "operations") {
    throw new Error("仅运营人员可删除草稿商品");
  }
  const target = products.find((item) => item.id === id);
  if (!target) throw new Error("未找到对应商品");
  if (target.status !== "draft") {
    throw new Error("仅草稿状态商品可删除，已进入审核链路的记录必须保留留痕");
  }
  return products.filter((item) => item.id !== id);
}

/**
 * 校验商品资料完整性、字符可读性、长度上限、SKU 唯一性与违禁极限词。
 * 入参：product 待校验商品；existingProducts 可选的现有商品列表（用于 SKU 查重）。
 * 出参：字段名到错误文案的对象，全部通过时返回空对象 {}。
 * 失败行为：不抛异常，所有问题以错误映射返回。
 */
export function validateProduct(product, existingProducts = []) {
  const errors = {};
  const name = String(product.name || "").trim();
  const sku = String(product.sku || "").trim();
  const category = String(product.category || "").trim();
  const supplier = String(product.supplier || "").trim();
  const description = String(product.description || "").trim();

  if (!name || name.length < 2) {
    errors.name = "商品名称至少需要 2 个字";
  } else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `商品名称不能超过 ${MAX_NAME_LENGTH} 个字`;
  } else if (!hasReadableText(name, 2)) {
    errors.name = "商品名称须包含有效中文、字母或数字，禁止纯符号乱码";
  }

  if (!sku) {
    errors.sku = "请填写商品编码";
  } else if (sku.length > MAX_SKU_LENGTH) {
    errors.sku = `商品编码不能超过 ${MAX_SKU_LENGTH} 个字符`;
  } else if (!hasReadableText(sku, 2)) {
    errors.sku = "商品编码须包含有效字母或数字";
  } else if (
    existingProducts.some(
      (item) =>
        item.id !== product.id &&
        String(item.sku || "").trim().toUpperCase() === sku.toUpperCase(),
    )
  ) {
    errors.sku = `商品编码“${sku}”已存在，请使用唯一编码`;
  }

  if (!category) errors.category = "请选择商品分类";

  if (product.price === null || product.price === undefined || product.price === "") {
    errors.price = "请填写销售价格";
  } else if (!Number.isFinite(Number(product.price)) || Number(product.price) < 0) {
    errors.price = "价格不能小于 0";
  }

  if (product.stock === null || product.stock === undefined || product.stock === "") {
    errors.stock = "请填写上架库存";
  } else if (!Number.isInteger(Number(product.stock)) || Number(product.stock) < 0) {
    errors.stock = "库存必须是 0 或正整数";
  }

  if (!supplier || supplier.length < 2) {
    errors.supplier = "请填写供应商名称（至少 2 个字）";
  } else if (supplier.length > MAX_SUPPLIER_LENGTH) {
    errors.supplier = `供应商名称不能超过 ${MAX_SUPPLIER_LENGTH} 个字`;
  } else if (!hasReadableText(supplier, 2)) {
    errors.supplier = "供应商名称禁止纯符号或乱码";
  }

  if (!description || description.length < MIN_DESCRIPTION_LENGTH) {
    errors.description = `商品资料至少需要 ${MIN_DESCRIPTION_LENGTH} 个字`;
  } else if (description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `商品资料不能超过 ${MAX_DESCRIPTION_LENGTH} 个字（当前 ${description.length} 字）`;
  } else if (!hasReadableText(description, 10)) {
    errors.description = "商品资料包含过多无意义符号，请补充真实描述";
  } else {
    const hitWord = PROHIBITED_AD_WORDS.find((word) => description.includes(word) || name.includes(word));
    if (hitWord) {
      errors.description = `包含违禁绝对化宣传词“${hitWord}”，请修改后再提交`;
    }
  }

  return errors;
}

/**
 * 执行商品审核状态流转，严格校验状态机、角色权限、资料完整性与驳回原因长度。
 * 入参：product 当前商品；nextStatus 目标状态；options 可选 now、actor、reason、role、existingProducts。
 * 出参：流转后的新商品对象。
 * 失败行为：非法流转、越权、资料不合规或驳回原因不足 6 字时抛出 Error。
 */
export function transitionProduct(product, nextStatus, options = {}) {
  if (!STATUS_META[nextStatus]) throw new Error("未知的审核状态");
  if (!TRANSITIONS[product.status]?.has(nextStatus)) {
    throw new Error(
      `商品不能从“${STATUS_META[product.status]?.label}”流转到“${STATUS_META[nextStatus].label}”`,
    );
  }

  // 权限校验：提交审核必须由运营发起；通过/驳回必须由审核员人工确认
  if (options.role) {
    if (nextStatus === "pending" && options.role !== "operations") {
      throw new Error("请切换为“运营”身份后再提交审核");
    }
    if (["approved", "rejected"].includes(nextStatus) && options.role !== "reviewer") {
      throw new Error("请切换为“审核”身份后再给出审核结论");
    }
  }

  if (nextStatus === "pending") {
    const errors = validateProduct(product, options.existingProducts || []);
    if (Object.keys(errors).length) {
      throw new Error(Object.values(errors)[0]);
    }
  }

  // 人工闸门：驳回必须给出至少 6 个字的具体理由，防止无效驳回导致运营无法整改
  const trimmedReason = String(options.reason || "").trim();
  if (nextStatus === "rejected") {
    if (trimmedReason.length < MIN_REJECTION_REASON_LENGTH || !hasReadableText(trimmedReason, 4)) {
      throw new Error(`请填写至少 ${MIN_REJECTION_REASON_LENGTH} 个字的有效驳回原因`);
    }
  }

  const now = options.now || new Date().toISOString();
  const actor = options.actor || (nextStatus === "pending" ? "王嘉铭" : "审核员");
  const action =
    nextStatus === "pending"
      ? "提交审核"
      : nextStatus === "approved"
        ? "审核通过"
        : "审核驳回";

  return {
    ...product,
    status: nextStatus,
    updatedAt: now,
    submittedAt: nextStatus === "pending" ? now : product.submittedAt,
    reviewedAt: ["approved", "rejected"].includes(nextStatus) ? now : null,
    reviewer: ["approved", "rejected"].includes(nextStatus) ? actor : null,
    rejectionReason: nextStatus === "rejected" ? trimmedReason : "",
    history: [
      ...product.history,
      {
        at: now,
        action,
        actor,
        note:
          nextStatus === "rejected"
            ? trimmedReason
            : nextStatus === "approved"
              ? "商品资料符合上架规范（审核员人工确认）"
              : "资料完整，等待审核",
      },
    ],
  };
}

/**
 * 汇总各审核状态商品数及已通过商品的可售总库存。
 * 入参：products 商品数组。
 * 出参：含 total、draft、pending、approved、rejected、inventory 的统计对象。
 * 失败行为：空数组安全返回全 0。
 */
export function calculateStats(products) {
  return products.reduce(
    (result, product) => {
      result.total += 1;
      if (result[product.status] !== undefined) {
        result[product.status] += 1;
      }
      if (product.status === "approved") {
        result.inventory += Number(product.stock) || 0;
      }
      return result;
    },
    { total: 0, draft: 0, pending: 0, approved: 0, rejected: 0, inventory: 0 },
  );
}

/**
 * 计算单条商品资料完整度百分比（与 validateProduct 保持完全一致的判定口径）。
 * 入参：product 商品对象。
 * 出参：0–100 整数百分比。
 * 失败行为：字段缺失时按未通过计数，不抛异常。
 */
export function completeness(product) {
  const name = String(product.name || "").trim();
  const sku = String(product.sku || "").trim();
  const supplier = String(product.supplier || "").trim();
  const description = String(product.description || "").trim();
  const priceOk =
    product.price !== null &&
    product.price !== undefined &&
    product.price !== "" &&
    Number.isFinite(Number(product.price)) &&
    Number(product.price) >= 0;
  const stockOk =
    product.stock !== null &&
    product.stock !== undefined &&
    product.stock !== "" &&
    Number.isInteger(Number(product.stock)) &&
    Number(product.stock) >= 0;

  const checks = [
    sku.length > 0 && sku.length <= MAX_SKU_LENGTH && hasReadableText(sku, 2),
    name.length >= 2 && name.length <= MAX_NAME_LENGTH && hasReadableText(name, 2),
    Boolean(String(product.category || "").trim()),
    priceOk,
    stockOk,
    supplier.length >= 2 && supplier.length <= MAX_SUPPLIER_LENGTH && hasReadableText(supplier, 2),
    description.length >= MIN_DESCRIPTION_LENGTH &&
      description.length <= MAX_DESCRIPTION_LENGTH &&
      hasReadableText(description, 10),
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

/**
 * 格式化人民币价格展示。
 * 入参：value 数值或空值。
 * 出参：如 "¥99.00" 或 "未填写"。
 * 失败行为：非法值返回 "未填写"。
 */
export function formatPrice(value) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
    return "未填写";
  }
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(Number(value));
}

/**
 * 格式化日期时间为紧凑中文展示。
 * 入参：value ISO 时间戳字符串。
 * 出参：中文日期时间或“尚未记录”。
 * 失败行为：空值返回“尚未记录”。
 */
export function formatDateTime(value) {
  if (!value) return "尚未记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "尚未记录";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
