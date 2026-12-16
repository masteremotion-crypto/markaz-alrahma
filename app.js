import { getMonthSummary, getStudentMonthSummary } from "./model.js";
import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

const STORAGE_KEY = "markaz-alrahma-data-v1";
const emptyState = () => ({ students: [], groups: [], attendance: [], payments: [] });
const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const monthNow = () => localDate(new Date()).slice(0, 7);
const today = () => localDate(new Date());
const money = (amount) => `${new Intl.NumberFormat("ar-EG").format(amount)} ج.م`;
const uid = () => crypto.randomUUID();

let state = loadState();
let activeView = "dashboard";

const viewRoot = document.querySelector("#view-root");
const modal = document.querySelector("#modal");
const modalForm = document.querySelector("#modal-form");
const toast = document.querySelector("#toast");
const authLayer = document.querySelector("#auth-layer");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
let cloudClient = null;
let cloudUser = null;
let syncTimer = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.students) && Array.isArray(saved.groups)) {
      return { ...emptyState(), ...saved };
    }
  } catch (error) {
    console.error("Could not read saved data", error);
  }
  return emptyState();
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (cloudUser && cloudClient) {
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      cloudClient.syncState(state).catch((error) => {
        console.error("Could not sync data", error);
        showToast("تعذر مزامنة البيانات. تحقق من الاتصال وحاول مجددًا.");
      });
    }, 350);
  }
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

function setView(view) {
  activeView = view;
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
  });
  render();
}

function pageHeading(title, description, action = "") {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}

function button(label, action, className = "button button-primary") {
  return `<button class="${className}" data-action="${action}">${label}</button>`;
}

function renderDashboard() {
  const summary = getMonthSummary(state, monthNow());
  const recent = [...state.payments].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const paymentsTable = recent.length
    ? `<div class="table-wrap"><table><thead><tr><th>الطالب</th><th>التاريخ</th><th>التفاصيل</th><th>المبلغ</th></tr></thead><tbody>${recent.map((payment) => {
      const student = state.students.find((item) => item.id === payment.studentId);
      return `<tr><td>${escapeHtml(student?.name ?? "طالب محذوف")}</td><td>${escapeHtml(payment.date)}</td><td>${escapeHtml(payment.description || "دفعة")}</td><td class="amount">${money(payment.amount)}</td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<div class="empty-state"><span>ج</span><strong>لا توجد مدفوعات مسجلة</strong><p>سجّل أول دفعة لتظهر هنا.</p></div>`;

  viewRoot.innerHTML = `${pageHeading("الرئيسية", "ملخص مصروفات السنتر لهذا الشهر", button("＋ تسجيل دفعة", "new-payment"))}
    <section class="stats-grid">
      <article class="stat-card"><span class="stat-icon green">♙</span><span class="stat-label">إجمالي الطلاب</span><strong>${state.students.length}</strong><small>طالب مسجل</small></article>
      <article class="stat-card"><span class="stat-icon blue">↙</span><span class="stat-label">المصروفات المحصلة</span><strong>${money(summary.paid)}</strong><small>منذ بداية الشهر</small></article>
      <article class="stat-card"><span class="stat-icon orange">◷</span><span class="stat-label">المتبقي للتحصيل</span><strong>${money(summary.due)}</strong><small>حسب الحضور والاشتراكات</small></article>
      <article class="stat-card"><span class="stat-icon purple">▦</span><span class="stat-label">المجموعات</span><strong>${state.groups.length}</strong><small>مجموعة مسجلة</small></article>
    </section>
    <section class="panel"><div class="panel-heading"><div><h2>أحدث المدفوعات</h2><p>آخر الدفعات المسجلة في السنتر</p></div><button class="text-button" data-view-link="payments">عرض الكل ←</button></div>${paymentsTable}</section>`;
}

function renderStudents() {
  const rows = state.students.map((student) => {
    const group = state.groups.find((item) => item.id === student.groupId);
    const summary = getStudentMonthSummary(state, student.id, monthNow());
    const status = summary.due === 0 ? `<span class="badge badge-paid">مسدد</span>` : `<span class="badge badge-due">متبقي ${money(summary.due)}</span>`;
    return `<tr><td><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.phone || "بدون رقم هاتف")}</small></td><td>${escapeHtml(group?.name ?? "بدون مجموعة")}</td><td>${group?.feeType === "perLesson" ? "بالحصة" : "شهري"}</td><td>${status}</td><td><button class="small-button" data-action="pay-student" data-id="${student.id}">تسجيل دفعة</button></td></tr>`;
  }).join("");
  viewRoot.innerHTML = `${pageHeading("الطلاب", "إدارة الطلاب ومتابعة المصروفات", button("＋ إضافة طالب", "new-student"))}
    <section class="panel"><div class="panel-heading"><div><h2>قائمة الطلاب</h2><p>${state.students.length} طالب</p></div><input id="student-search" class="search-input" type="search" placeholder="ابحث عن طالب..." aria-label="ابحث عن طالب"></div>
      ${state.students.length ? `<div class="table-wrap"><table id="students-table"><thead><tr><th>الطالب</th><th>المجموعة</th><th>نظام الحساب</th><th>حالة المصروفات</th><th>إجراء</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state"><span>♙</span><strong>لم تضف طلابًا بعد</strong><p>ابدأ بإضافة طالب لمتابعة حضوره ومصروفاته.</p>${button("إضافة أول طالب", "new-student")}</div>`}
    </section>`;
  document.querySelector("#student-search")?.addEventListener("input", (event) => {
    const query = event.target.value.trim().toLocaleLowerCase("ar");
    document.querySelectorAll("#students-table tbody tr").forEach((row) => {
      row.hidden = !row.textContent.toLocaleLowerCase("ar").includes(query);
    });
  });
}

function renderGroups() {
  const cards = state.groups.map((group) => {
    const count = state.students.filter((student) => student.groupId === group.id).length;
    const fee = group.feeType === "perLesson" ? "للحصة" : "شهريًا";
    return `<article class="group-card"><div class="group-card-icon">▦</div><div class="group-card-content"><h3>${escapeHtml(group.name)}</h3><p>${count} طالب · ${escapeHtml(fee)}</p></div><strong>${money(group.amount)}</strong></article>`;
  }).join("");
  viewRoot.innerHTML = `${pageHeading("المجموعات", "أنشئ مجموعات وحدد طريقة حساب المصروفات", button("＋ إضافة مجموعة", "new-group"))}
    ${state.groups.length ? `<section class="group-grid">${cards}</section>` : `<section class="panel"><div class="empty-state"><span>▦</span><strong>لا توجد مجموعات مسجلة</strong><p>أضف مجموعة وحدد رسومها الشهرية أو سعر الحصة.</p>${button("إضافة أول مجموعة", "new-group")}</div></section>`}`;
}

function renderAttendance() {
  const groupOptions = state.groups.map((group) => `<option value="${group.id}">${escapeHtml(group.name)}</option>`).join("");
  viewRoot.innerHTML = `${pageHeading("الحضور", "سجل حضور الطلاب، ويُحسب رسوم الحصة تلقائيًا")}
    <section class="panel attendance-panel">
      ${state.groups.length ? `<div class="attendance-controls"><label>المجموعة<select id="attendance-group">${groupOptions}</select></label><label>التاريخ<input id="attendance-date" type="date" value="${today()}"></label></div><div id="attendance-roster"></div>` : `<div class="empty-state"><span>✓</span><strong>أضف مجموعة أولًا</strong><p>تحتاج إلى مجموعة لتسجيل حضور طلابها.</p>${button("إضافة مجموعة", "new-group")}</div>`}
    </section>`;
  if (state.groups.length) {
    const groupSelect = document.querySelector("#attendance-group");
    const dateInput = document.querySelector("#attendance-date");
    const renderRoster = () => {
      const groupId = groupSelect.value;
      const date = dateInput.value;
      const students = state.students.filter((student) => student.groupId === groupId);
      const presentIds = new Set(state.attendance.filter((item) => item.date === date && item.present).map((item) => item.studentId));
      const roster = document.querySelector("#attendance-roster");
      roster.innerHTML = students.length
        ? `<div class="roster-head"><h2>طلاب المجموعة (${students.length})</h2><span>${escapeHtml(date)}</span></div><div class="roster-list">${students.map((student) => `<label class="roster-item"><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.phone || "")}</small></span><input type="checkbox" name="present-student" value="${student.id}" ${presentIds.has(student.id) ? "checked" : ""}><span class="check-label">حاضر</span></label>`).join("")}</div><button class="button button-primary attendance-save" data-action="save-attendance">حفظ الحضور</button>`
        : `<div class="empty-state compact"><strong>لا يوجد طلاب في هذه المجموعة</strong><p>أضف طالبًا وحدد له هذه المجموعة.</p>${button("إضافة طالب", "new-student")}</div>`;
    };
    groupSelect.addEventListener("change", renderRoster);
    dateInput.addEventListener("change", renderRoster);
    renderRoster();
  }
}

function renderPayments() {
  const rows = [...state.payments].sort((a, b) => b.date.localeCompare(a.date)).map((payment) => {
    const student = state.students.find((item) => item.id === payment.studentId);
    const group = state.groups.find((item) => item.id === student?.groupId);
    return `<tr><td><strong>${escapeHtml(student?.name ?? "طالب محذوف")}</strong><small>${escapeHtml(group?.name ?? "")}</small></td><td>${escapeHtml(payment.date)}</td><td>${escapeHtml(payment.description || "دفعة")}</td><td class="amount">${money(payment.amount)}</td></tr>`;
  }).join("");
  viewRoot.innerHTML = `${pageHeading("المدفوعات", "سجل الدفعات ومراجعة التحصيل", button("＋ تسجيل دفعة", "new-payment"))}
    <section class="panel"><div class="panel-heading"><div><h2>سجل المدفوعات</h2><p>${state.payments.length} دفعة مسجلة</p></div></div>
      ${state.payments.length ? `<div class="table-wrap"><table><thead><tr><th>الطالب</th><th>التاريخ</th><th>التفاصيل</th><th>المبلغ</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state"><span>ج</span><strong>لا توجد مدفوعات</strong><p>سجّل دفعة طالب لتظهر في السجل.</p>${button("تسجيل أول دفعة", "new-payment")}</div>`}
    </section>`;
}

function render() {
  const views = { dashboard: renderDashboard, students: renderStudents, groups: renderGroups, attendance: renderAttendance, payments: renderPayments };
  (views[activeView] ?? renderDashboard)();
}

function field(label, name, type = "text", options = {}) {
  const required = options.required === false ? "" : "required";
  if (type === "select") {
    return `<label>${label}<select name="${name}" ${required}>${options.options}</select></label>`;
  }
  return `<label>${label}<input name="${name}" type="${type}" ${required} ${options.min !== undefined ? `min="${options.min}"` : ""} ${options.step ? `step="${options.step}"` : ""} ${options.value !== undefined ? `value="${options.value}"` : ""} ${options.placeholder ? `placeholder="${options.placeholder}"` : ""}></label>`;
}

function showForm(title, kind, fields) {
  document.querySelector("#modal-title").textContent = title;
  document.querySelector("#modal-fields").innerHTML = fields;
  modalForm.dataset.kind = kind;
  modal.showModal();
}

function showStudentForm() {
  if (!state.groups.length) {
    showToast("أضف مجموعة أولًا ثم سجّل الطالب.");
    setView("groups");
    return;
  }
  const options = state.groups.map((group) => `<option value="${group.id}">${escapeHtml(group.name)}</option>`).join("");
  showForm("إضافة طالب", "student", `${field("اسم الطالب", "name", "text", { placeholder: "اكتب اسم الطالب" })}${field("رقم الهاتف", "phone", "tel", { required: false, placeholder: "اختياري" })}${field("المجموعة", "groupId", "select", { options })}`);
}

function showGroupForm() {
  showForm("إضافة مجموعة", "group", `${field("اسم المجموعة", "name", "text", { placeholder: "مثال: رياضيات - أولى ثانوي" })}${field("طريقة حساب المصروفات", "feeType", "select", { options: '<option value="monthly">اشتراك شهري</option><option value="perLesson">بالحصة</option>' })}${field("قيمة الاشتراك أو الحصة (جنيه)", "amount", "number", { min: "0.01", step: "0.01", placeholder: "مثال: 500" })}`);
}

function showPaymentForm(studentId = "") {
  if (!state.students.length) {
    showToast("أضف طالبًا أولًا لتسجيل دفعة.");
    setView("students");
    return;
  }
  const options = state.students.map((student) => `<option value="${student.id}" ${student.id === studentId ? "selected" : ""}>${escapeHtml(student.name)}</option>`).join("");
  showForm("تسجيل دفعة", "payment", `${field("الطالب", "studentId", "select", { options })}${field("المبلغ (جنيه)", "amount", "number", { min: "0.01", step: "0.01", placeholder: "مثال: 300" })}${field("تاريخ الدفع", "date", "date", { value: today() })}${field("التفاصيل", "description", "text", { required: false, placeholder: "مثال: مصروف شهر ديسمبر" })}`);
}

document.querySelector("#navigation").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button) setView(button.dataset.view);
});

document.addEventListener("click", (event) => {
  const link = event.target.closest("[data-view-link]");
  if (link) {
    setView(link.dataset.viewLink);
    return;
  }
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  switch (actionButton.dataset.action) {
    case "new-student": showStudentForm(); break;
    case "new-group": showGroupForm(); break;
    case "new-payment": showPaymentForm(); break;
    case "pay-student": showPaymentForm(actionButton.dataset.id); break;
    case "close-modal": modal.close(); break;
    case "save-attendance": {
      const groupId = document.querySelector("#attendance-group").value;
      const date = document.querySelector("#attendance-date").value;
      const presentIds = new Set([...document.querySelectorAll('input[name="present-student"]:checked')].map((input) => input.value));
      state.attendance = state.attendance.filter((item) => !(item.date === date && state.students.find((student) => student.id === item.studentId)?.groupId === groupId));
      state.students.filter((student) => student.groupId === groupId).forEach((student) => {
        state.attendance.push({ studentId: student.id, date, present: presentIds.has(student.id) });
      });
      saveState();
      showToast("تم حفظ الحضور.");
      renderAttendance();
      break;
    }
  }
});

modalForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(modalForm));
  const kind = modalForm.dataset.kind;
  if (kind === "student") {
    state.students.push({ id: uid(), name: data.name.trim(), phone: data.phone.trim(), groupId: data.groupId });
  } else if (kind === "group") {
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) return showToast("أدخل مبلغًا صحيحًا أكبر من صفر.");
    state.groups.push({ id: uid(), name: data.name.trim(), feeType: data.feeType, amount });
  } else if (kind === "payment") {
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) return showToast("أدخل مبلغًا صحيحًا أكبر من صفر.");
    state.payments.push({ id: uid(), studentId: data.studentId, amount, date: data.date, description: data.description.trim() });
  }
  saveState();
  modal.close();
  showToast(kind === "payment" ? "تم تسجيل الدفعة." : "تم الحفظ بنجاح.");
  render();
});

document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium" }).format(new Date());
render();

function setCloudStatus(message) {
  document.querySelector("#cloud-status").textContent = message;
}

function showCloudError(error) {
  console.error("Cloud connection error", error);
  setCloudStatus("تعذر الاتصال بالسحابة");
  const messages = {
    "auth/invalid-credential": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/too-many-requests": "محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.",
    "permission-denied": "هذا الحساب غير مضاف إلى أعضاء السنتر.",
    "unavailable": "تعذر الاتصال بالسحابة. تحقق من الإنترنت.",
    "TypeError": "تعذر تحميل Firebase. تحقق من اتصال الإنترنت ثم أعد فتح التطبيق.",
  };
  const code = error?.code ?? error?.name;
  const message = messages[code] ?? "حدث خطأ أثناء الاتصال. تحقق من إعدادات Firebase وصلاحيات الحساب.";
  loginError.textContent = message;
  showToast(message);
}

async function initializeCloud() {
  if (!isFirebaseConfigured()) {
    setCloudStatus("حفظ محلي");
    return;
  }

  setCloudStatus("الاتصال بالسحابة...");
  authLayer.hidden = false;
  const { createCloudClient } = await import("./firebase-service.js");
  cloudClient = createCloudClient(firebaseConfig, {
    onUser(user) {
      cloudUser = user;
      document.querySelector("#account-email").hidden = !user;
      document.querySelector("#account-email").textContent = user?.email ?? "";
      document.querySelector("#sign-out").hidden = !user;
      authLayer.hidden = Boolean(user);
      if (!user) {
        authLayer.hidden = false;
        loginError.textContent = "";
      }
    },
    onData(remoteState) {
      authLayer.hidden = Boolean(cloudUser);
      if (JSON.stringify(state) === JSON.stringify(remoteState)) return;
      state = remoteState;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      render();
      if (cloudUser) loginError.textContent = "";
    },
    onStatus: setCloudStatus,
    onError: showCloudError,
  }, () => state);
  cloudClient.start();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!cloudClient) {
    loginError.textContent = "تعذر تجهيز الاتصال بـFirebase. تأكد من الإنترنت ثم حدّث الصفحة.";
    return;
  }
  loginError.textContent = "";
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = "جارٍ التحقق...";
  const formData = new FormData(loginForm);
  try {
    const credentials = await cloudClient.signIn(String(formData.get("email")).trim(), String(formData.get("password")));
    cloudUser = credentials.user;
    authLayer.hidden = true;
    document.querySelector("#account-email").hidden = false;
    document.querySelector("#account-email").textContent = credentials.user.email ?? "";
    document.querySelector("#sign-out").hidden = false;
  } catch (error) {
    showCloudError(error);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "دخول إلى السنتر";
  }
});

document.querySelector("#sign-out").addEventListener("click", async () => {
  try {
    await cloudClient?.signOut();
  } catch (error) {
    showCloudError(error);
  }
});

initializeCloud().catch(showCloudError);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error) => console.error("Service worker registration failed", error));
}
