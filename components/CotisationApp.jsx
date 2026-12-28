"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { CATEGORIES, FILIERES, MONTHS, isValidPhone } from "@/lib/config";

// Constantes de contact et de configuration de la trésorerie
const NUMERO_WAVE = "01 51 03 89 20";
const WHATSAPP_NUMBER = "2250151038920";
const WHATSAPP_DISPLAY = "+225 0151038920";
const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
  "Bonjour AEGCM Bureau Exécutif, j'ai besoin d'assistance concernant ma cotisation."
)}`;

// Lien marchand Wave sans montant fixe
const WAVE_LIEN = "https://pay.wave.com/m/M_ci_woXQ0Lbj1VvZ/c/ci/";
const ADMIN_VIEW = "Espace admin (Trésorière)";
const ADMIN_PASSWORD = "AEGCMESETEC@2026";

// Montants Wave appliqués selon le type de cotisation (par mois)
const WAVE_UNIT_AMOUNTS = {
  etudiant: 206,
  bureau: 1010,
};

const emptyForm = {
  lastName: "",
  firstName: "",
  filiere: "",
  waveNumber: "",
  transactionId: "",
};

// Formate de manière tolérante les différents champs de date possibles
function formatPaymentDate(value) {
  if (!value) return "-";
  if (typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString("fr-FR");
  }
  const str = String(value).trim();
  if (!str) return "-";

  // Si c'est déjà une chaîne FR "JJ/MM/AAAA HH:MM:SS"
  if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    return str;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleString("fr-FR");
  }
  return str;
}

function getItemRawDate(item) {
  return (
    item?.date ??
    item?.createdAt ??
    item?.created_at ??
    item?.timestamp ??
    item?.submittedAt ??
    ""
  );
}

export default function CotisationApp() {
  const formRef = useRef(null);

  // Navigation principale ("home" | "contact" | ADMIN_VIEW) et animation d'accueil
  const [view, setView] = useState("home");
  const [welcome, setWelcome] = useState("show");

  // État du formulaire de cotisation et du flux manuel en 2 étapes
  const [type, setType] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [months, setMonths] = useState([]);
  const [formError, setFormError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [waveOpened, setWaveOpened] = useState(false);
  const [copied, setCopied] = useState(false);

  // Authentification et visibilité du mot de passe pour l'espace trésorière
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  // Données, filtres, recherche et erreurs de l'espace admin
  const [payants, setPayants] = useState([]);
  const [loadingPayants, setLoadingPayants] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [updatingKey, setUpdatingKey] = useState("");
  const [adminSearch, setAdminSearch] = useState("");
  const [adminFilter, setAdminFilter] = useState("all");

  const activeType = type || "etudiant";
  const category = type ? CATEGORIES[type] : null;
  const unitAmount = category ? category.unitAmount : CATEGORIES.etudiant.unitAmount;
  const waveUnitAmount = WAVE_UNIT_AMOUNTS[activeType] ?? WAVE_UNIT_AMOUNTS.etudiant;
  const monthMultiplier = Math.max(months.length, 1);
  const calculatedWaveTotal = monthMultiplier * waveUnitAmount;

  // Fait disparaître progressivement la bannière de bienvenue après chargement
  useEffect(() => {
    const t1 = setTimeout(() => setWelcome("fade"), 2000);
    const t2 = setTimeout(() => setWelcome("done"), 2650);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  // Récupère la liste des payants depuis l'API
  const loadPayants = useCallback(async () => {
    setLoadingPayants(true);
    setAdminError("");
    try {
      const res = await fetch("/api/payants", { cache: "no-store" });
      const data = await res.json();
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data.payants)
        ? data.payants
        : Array.isArray(data.payments)
        ? data.payments
        : [];
      setPayants(list);
    } catch {
      setPayants([]);
      setAdminError("Impossible de charger la liste des payants.");
    } finally {
      setLoadingPayants(false);
    }
  }, []);

  // Met à jour le statut d'une cotisation ("validated" ou "rejected")
  async function updatePaymentStatus(item, nextStatus) {
    const ref = item?.reference || item?.ref || "";
    const id = item?.id ?? "";
    const txId = item?.transactionId || item?.txId || item?.idTransaction || "";
    const key = ref || txId || String(id);
    if (!key) return;

    setAdminError("");
    setUpdatingKey(key);

    try {
      let res = await fetch("/api/admin/payments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, reference: ref, transactionId: txId, status: nextStatus }),
      });

      if (!res.ok && (res.status === 404 || res.status === 405)) {
        res = await fetch("/api/payants", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, reference: ref, transactionId: txId, status: nextStatus }),
        });
      }

      if (!res.ok) {
        throw new Error(`Mise à jour du statut refusée par le serveur (HTTP ${res.status}).`);
      }

      const nowIso = new Date().toISOString();
      setPayants((prev) =>
        prev.map((p, idx) => {
          const pKey = p?.reference || p?.ref || p?.transactionId || String(p?.id ?? idx);
          if (pKey !== key) return p;
          return {
            ...p,
            status: nextStatus,
            rejectedAt: nextStatus === "rejected" ? nowIso : p.rejectedAt,
            validatedAt: nextStatus === "validated" ? nowIso : p.validatedAt,
          };
        })
      );
      await loadPayants();
    } catch (err) {
      setAdminError(err?.message || "Impossible de modifier le statut.");
    } finally {
      setUpdatingKey("");
    }
  }

  // Recharge les payants dès que l'espace admin est déverrouillé
  useEffect(() => {
    if (view === ADMIN_VIEW && isAdminUnlocked) {
      loadPayants();
    }
  }, [view, isAdminUnlocked, loadPayants]);

  // Change de vue et remonte en haut de la page
  function goTo(nextView) {
    setView(nextView);
    setPasswordError("");
    setAdminError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Vérifie le mot de passe admin et ouvre la liste des payants
  function handleAdminLogin(e) {
    e.preventDefault();
    if (passwordInput === ADMIN_PASSWORD) {
      setIsAdminUnlocked(true);
      setPasswordError("");
      setPasswordInput("");
      setShowPassword(false);
      loadPayants();
    } else {
      setPasswordError("Mot de passe incorrect.");
    }
  }

  // Verrouille l'espace admin et réinitialise les champs de connexion
  function handleAdminLock() {
    setIsAdminUnlocked(false);
    setPasswordInput("");
    setShowPassword(false);
    setPasswordError("");
  }

  // Sélectionne le type de cotisation (Étudiant ou Bureau)
  function selectType(nextType) {
    setType(nextType);
    setFormError("");
    setSubmitSuccess("");
    setWaveOpened(false);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  // Met à jour un champ texte ou sélecteur du formulaire
  function updateField(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  // Ajoute ou retire un mois sélectionné
  function toggleMonth(month) {
    setMonths((prev) => {
      const next = prev.includes(month) ? prev.filter((m) => m !== month) : [...prev, month];
      return MONTHS.filter((m) => next.includes(m));
    });
  }

  // Copie le numéro Wave dans le presse-papiers
  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(NUMERO_WAVE.replace(/\s/g, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
    }
  }

  // Valide les informations de base avant d'ouvrir Wave
  function validateBaseForm() {
    const valeur = calculatedWaveTotal;
    if (!form.lastName.trim() || !form.firstName.trim()) {
      return "Veuillez renseigner votre nom et votre prénom.";
    }
    if (!form.filiere) {
      return "Veuillez sélectionner votre filière.";
    }
    if (months.length === 0) {
      return "Veuillez sélectionner au moins un mois.";
    }
    if (!valeur || valeur < 100) {
      return "Montant invalide (minimum 100 FCFA).";
    }
    if (form.waveNumber.trim() && !isValidPhone(form.waveNumber.trim())) {
      return "Numéro Wave invalide : saisissez 10 chiffres (ex. 0700000000).";
    }
    return "";
  }

  // Étape 1 : ouvre Wave dans un nouvel onglet SANS enregistrer dans /api/payants
  function handleOpenWave() {
    setFormError("");
    setSubmitSuccess("");

    const errorMsg = validateBaseForm();
    if (errorMsg) {
      setFormError(errorMsg);
      return;
    }

    const separateur = WAVE_LIEN.includes("?") ? "&" : "?";
    const waveUrl = `${WAVE_LIEN}${separateur}amount=${calculatedWaveTotal}`;
    window.open(waveUrl, "_blank", "noopener,noreferrer");
    setWaveOpened(true);
  }

  // Étape 2 : enregistre la cotisation UNIQUEMENT après confirmation manuelle + ID transaction
  async function handleConfirmPayment(event) {
    if (event) event.preventDefault();
    setFormError("");
    setSubmitSuccess("");

    const errorMsg = validateBaseForm();
    if (errorMsg) {
      setFormError(errorMsg);
      return;
    }

    const txId = form.transactionId.trim();
    if (txId.length < 4) {
      setFormError("Veuillez saisir l'ID de transaction Wave (minimum 4 caractères) après paiement.");
      return;
    }

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const res = await fetch("/api/payants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lastName: form.lastName.trim(),
          firstName: form.firstName.trim(),
          filiere: form.filiere,
          type: category ? category.formTitle : activeType,
          months,
          waveNumber: form.waveNumber.trim(),
          transactionId: txId,
          montant: calculatedWaveTotal,
          status: "pending",
          date: nowIso,
          createdAt: nowIso,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || "Impossible d'enregistrer la cotisation.");
      }

      setSubmitSuccess(
        `Cotisation déclarée (ID : ${txId}). Elle apparaît en attente de vérification dans l'espace trésorière.`
      );
      setForm(emptyForm);
      setMonths([]);
      setWaveOpened(false);
    } catch (err) {
      setFormError(err?.message || "Erreur réseau lors de l'enregistrement.");
    } finally {
      setIsSubmitting(false);
    }
  }

  // Filtre les payants selon l'onglet choisi (dont "Cotisations rejetées") et la recherche
  const filteredPayants = useMemo(() => {
    const q = adminSearch.trim().toLowerCase();
    return payants.filter((item) => {
      const statusVal = String(item.status || "pending").toLowerCase();
      if (adminFilter === "rejected") {
        if (statusVal !== "rejected") return false;
      } else {
        if (statusVal === "rejected") return false;
        const typeVal = String(item.type || item.category || "").toLowerCase();
        if (adminFilter === "etudiant" && !typeVal.includes("étudiant") && !typeVal.includes("etudiant")) {
          return false;
        }
        if (adminFilter === "bureau" && !typeVal.includes("bureau")) {
          return false;
        }
      }

      if (!q) return true;

      const fullName = `${item.lastName || ""} ${item.firstName || ""} ${item.member || item.nom || ""}`;
      const monthsText = Array.isArray(item.months) ? item.months.join(", ") : item.months || "";
      const refText = item.reference || item.ref || "";
      const txId = item.transactionId || item.txId || item.idTransaction || "";
      const waveNum = item.waveNumber || item.payerWave || item.wave || "";
      const filiere = item.filiere || "";

      return [fullName, monthsText, refText, txId, waveNum, filiere, statusVal]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [payants, adminSearch, adminFilter]);

  // Calcule le total des montants affichés dans l'onglet actif
  const totalMontantAdmin = useMemo(
    () => filteredPayants.reduce((sum, item) => sum + (Number(item.montant ?? item.amount ?? 0) || 0), 0),
    [filteredPayants]
  );

  // Nombre de cotisations rejetées pour le badge sur l'onglet
  const rejectedCount = useMemo(
    () => payants.filter((item) => String(item.status || "pending").toLowerCase() === "rejected").length,
    [payants]
  );

  // Exporte la liste filtrée des payants au format CSV compatible Excel
  function exportPayantsExcel() {
    const headers = [
      "Date paiement",
      "Référence",
      "Nom",
      "Prénom",
      "Filière",
      "Type de cotisation",
      "Mois",
      "Montant (FCFA)",
      "Wave (Payeur)",
      "ID Transaction",
      "Statut",
      "Date validation / rejet",
    ];

    const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;

    const rows = filteredPayants.map((item, idx) => {
      const monthsStr = Array.isArray(item.months) ? item.months.join(", ") : item.months || "-";
      const dateStr = formatPaymentDate(getItemRawDate(item));
      const refStr = item.reference || item.ref || `AEGCM-${String(item.id || idx + 1).slice(-6)}`;
      const txStr = item.transactionId || item.txId || item.idTransaction || "-";
      const waveStr = item.waveNumber || item.payerWave || item.wave || "-";
      const amountNum = Number(item.montant ?? item.amount ?? 0) || 0;
      const statusVal = String(item.status || "pending").toLowerCase();
      const statusLabel =
        statusVal === "validated" ? "Validée" : statusVal === "rejected" ? "Rejetée" : "En attente";
      const decisionDateRaw =
        statusVal === "rejected"
          ? item.rejectedAt || item.updatedAt || ""
          : statusVal === "validated"
          ? item.validatedAt || item.updatedAt || ""
          : "";
      const decisionDateStr = decisionDateRaw ? formatPaymentDate(decisionDateRaw) : "-";

      return [
        escapeCsv(dateStr),
        escapeCsv(refStr),
        escapeCsv(item.lastName || item.nom || "-"),
        escapeCsv(item.firstName || item.prenom || "-"),
        escapeCsv(item.filiere || "-"),
        escapeCsv(item.type || item.category || "-"),
        escapeCsv(monthsStr),
        escapeCsv(amountNum),
        escapeCsv(waveStr),
        escapeCsv(txStr),
        escapeCsv(statusLabel),
        escapeCsv(decisionDateStr),
      ];
    });

    const csvContent =
      "\uFEFF" + [headers.map(escapeCsv).join(";"), ...rows.map((r) => r.join(";"))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute("download", `liste-payants-aegcm-${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {/* Barre de navigation supérieure avec titre sur deux lignes et accès aux vues */}
      <header className="navbar">
        <a
          href="#accueil"
          className="brand-title"
          onClick={(e) => {
            e.preventDefault();
            goTo("home");
          }}
        >
          AEGCM-<span>TRÉSORERIE</span>
          <br />
          <span style={{ fontSize: "0.75em", display: "block", color: "#000000" }}>
            ESETEC YAMOUSSOUKRO
          </span>
        </a>
        <nav className="nav-actions" aria-label="Navigation principale">
          <button type="button" className={`nav-btn${view === "home" ? " active" : ""}`} onClick={() => goTo("home")}>
            Accueil
          </button>
          <button type="button" className={`nav-btn${view === "contact" ? " active" : ""}`} onClick={() => goTo("contact")}>
            Contact
          </button>
          <button
            type="button"
            className={`nav-btn${view === ADMIN_VIEW ? " active" : ""}`}
            style={{ backgroundColor: "#ea580c", color: "#ffffff", borderColor: "#ea580c" }}
            onClick={() => goTo(ADMIN_VIEW)}
          >
            {ADMIN_VIEW}
          </button>
        </nav>
      </header>

      <main className="main-container">
        {/* Vue Accueil : choix du type de cotisation et formulaire de paiement Wave manuel */}
        <div id="homeView" className={view === "home" ? "" : "hidden"}>
          <section className="hero-stage" aria-live="polite">
            {welcome !== "done" && (
              <div className={`welcome-banner${welcome === "fade" ? " fade-out" : ""}`}>
                Bienvenue dans AEGCM-TRÉSORERIE
              </div>
            )}

            {welcome === "done" && (
              <div className="choice-panel visible">
                <h1 className="choice-prompt">Choisissez la cotisation à effectuer</h1>
                <div className="cotisation-buttons">
                  <button
                    type="button"
                    className={`choice-btn btn-student${type === "etudiant" ? " selected" : ""}`}
                    onClick={() => selectType("etudiant")}
                  >
                    <span>COTISATIONS ÉTUDIANTS</span>
                    <span>(200F)</span>
                  </button>
                  <button
                    type="button"
                    className={`choice-btn btn-bureau${type === "bureau" ? " selected" : ""}`}
                    onClick={() => selectType("bureau")}
                  >
                    <span>COTISATIONS MEMBRE DU BUREAU</span>
                    <span>(1000F)</span>
                  </button>
                </div>

                <div className="logo-below-buttons">
                  <Image
                    src="/logo-aegcm.jpeg"
                    alt="Logo AEGCM — Amicale des Étudiants du Génie Civil et Minier"
                    width={205}
                    height={205}
                    priority
                  />
                </div>
              </div>
            )}
          </section>

          {/* Formulaire détaillé affiché après sélection d'une catégorie */}
          <section
            ref={formRef}
            className={`form-card${type ? " active" : ""}`}
            aria-label="Formulaire de cotisation"
          >
            <div className="form-header">
              <h2>{category ? category.formTitle : "Formulaire de cotisation"}</h2>
              <span className={`tarif-badge${type === "bureau" ? " bureau" : ""}`}>
                Tarif : {unitAmount} F / mois
              </span>
            </div>

            <form id="cotisationForm" onSubmit={handleConfirmPayment} noValidate>
              {/* Bloc numéro Wave de réception avec bouton copier */}
              <div className="amount-box" style={{ marginBottom: "1.25rem" }}>
                <div className="helper-text">Numéro Wave de réception</div>
                <div className="wave-number">{NUMERO_WAVE}</div>
                <button type="button" className="copy-btn" onClick={copyNumber}>
                  {copied ? "Numéro copié ✓" : "Copier le numéro"}
                </button>
              </div>

              <div className="form-grid">
                <div className="field-group">
                  <label htmlFor="lastName">Nom</label>
                  <input type="text" id="lastName" name="lastName" placeholder="Ex. Koné" value={form.lastName} onChange={updateField} />
                </div>

                <div className="field-group">
                  <label htmlFor="firstName">Prénom</label>
                  <input type="text" id="firstName" name="firstName" placeholder="Ex. Aminata" value={form.firstName} onChange={updateField} />
                </div>

                <div className="field-group full-width">
                  <label htmlFor="filiere">Filière</label>
                  <select id="filiere" name="filiere" value={form.filiere} onChange={updateField}>
                    <option value="">-- Sélectionnez votre filière --</option>
                    {FILIERES.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>

                <div className="field-group full-width">
                  <label>Mois (Janvier à Décembre)</label>
                  <span className="helper-text">Cliquez sur un ou plusieurs mois pour mettre à jour le montant suggéré.</span>
                  <div className="months-calendar">
                    {MONTHS.map((month) => {
                      const checked = months.includes(month);
                      return (
                        <label key={month} className={`month-chip${checked ? " checked" : ""}`}>
                          <input type="checkbox" name="months" value={month} checked={checked} onChange={() => toggleMonth(month)} />
                          {month}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="field-group full-width">
                  <label htmlFor="waveNumber">Votre numéro Wave (optionnel)</label>
                  <input type="tel" id="waveNumber" name="waveNumber" placeholder="Ex. 0700000000" value={form.waveNumber} onChange={updateField} />
                </div>
              </div>

              <div className="summary-box">
                <div>
                  <div className="helper-text">
                    {months.length === 0
                      ? "Aucun mois sélectionné"
                      : `Mois (${months.length}) : ${months.join(", ")}`}
                  </div>
                  <div className="summary-total">
                    Montant Wave : {calculatedWaveTotal} F
                  </div>
                </div>
                <div className="merchant-badge">Étape 1 : Wave • Étape 2 : Preuve</div>
              </div>

              {/* Étape 1 : ouverture Wave sans écriture en base */}
              <button type="button" className="pay-wave-btn" onClick={handleOpenWave}>
                1. Payer avec Wave (nouvel onglet)
              </button>

              {/* Étape 2 : déclaration uniquement après paiement effectif */}
              <div
                style={{
                  marginTop: "1rem",
                  padding: "1rem",
                  borderRadius: "12px",
                  border: "1px solid #e5e7eb",
                  backgroundColor: "#f9fafb",
                }}
              >
                <div className="field-group" style={{ marginBottom: "0.75rem" }}>
                  <label htmlFor="transactionId">2. ID de transaction Wave (obligatoire après paiement)</label>
                  <span className="helper-text">
                    Si vous quittez Wave sans payer, n&apos;envoyez pas ce formulaire : rien ne sera enregistré.
                  </span>
                  <input
                    type="text"
                    id="transactionId"
                    name="transactionId"
                    placeholder="Ex. T123456789ABC"
                    value={form.transactionId}
                    onChange={updateField}
                  />
                </div>

                {waveOpened && (
                  <p className="helper-text" style={{ color: "#ea580c", marginBottom: "0.6rem" }}>
                    Wave est ouvert dans l&apos;autre onglet. Une fois le prélèvement effectué, saisissez l&apos;ID puis confirmez.
                  </p>
                )}

                {formError && (
                  <div className="form-error" role="alert" style={{ marginBottom: "0.75rem" }}>
                    {formError}
                  </div>
                )}

                {submitSuccess && (
                  <div
                    role="status"
                    style={{
                      marginBottom: "0.75rem",
                      padding: "0.75rem 1rem",
                      borderRadius: "8px",
                      backgroundColor: "#ecfdf5",
                      color: "#065f46",
                      border: "1px solid #a7f3d0",
                      fontWeight: 600,
                    }}
                  >
                    {submitSuccess}
                  </div>
                )}

                <button
                  type="submit"
                  className="back-home-btn"
                  disabled={isSubmitting}
                  style={{
                    width: "100%",
                    backgroundColor: "#111827",
                    color: "#ffffff",
                    borderColor: "#111827",
                  }}
                >
                  {isSubmitting ? "Enregistrement..." : "Confirmer mon paiement effectué"}
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* Vue Contact : informations du bureau exécutif, lien WhatsApp et retour accueil */}
        <section className={`contact-view${view === "contact" ? " active" : ""}`} aria-label="Contact Trésorerie AEGCM">
          <h2>Contact — Trésorerie AEGCM</h2>
          <p>
            Besoin d&apos;assistance pour votre cotisation ? Contactez directement la trésorerie de l&apos;association.
          </p>

          <div className="contact-cards">
            <div className="contact-item">
              <strong>Trésorerie Générale</strong>
              <span>AEGCM Bureau Exécutif</span>
            </div>
            <div className="contact-item">
              <strong>Téléphone / WhatsApp</strong>
              <span>{WHATSAPP_DISPLAY}</span>
            </div>
            <div className="contact-item">
              <strong>Numéro Wave</strong>
              <span>{NUMERO_WAVE}</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center", marginTop: "1.25rem" }}>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="back-home-btn"
              style={{
                backgroundColor: "#111827",
                color: "#ffffff",
                borderColor: "#111827",
                textDecoration: "none",
              }}
            >
              WhatsApp AEGCM Bureau Exécutif
            </a>
            <button
              type="button"
              className="back-home-btn"
              style={{ backgroundColor: "#ea580c", color: "#ffffff", borderColor: "#ea580c" }}
              onClick={() => goTo("home")}
            >
              Retour à l&apos;accueil
            </button>
          </div>
        </section>

        {/* Vue Espace Admin : connexion sécurisée puis liste filtrable, validation/rejet et export */}
        {view === ADMIN_VIEW && (
          <section aria-label="Espace Administrateur — Liste des payants" style={{ marginTop: "1.5rem" }}>
            {!isAdminUnlocked ? (
              <div
                style={{
                  maxWidth: "460px",
                  margin: "2.5rem auto",
                  padding: "2rem 1.75rem",
                  borderTop: "4px solid #f97316",
                  borderRight: "1px solid #f1f5f9",
                  borderBottom: "1px solid #f1f5f9",
                  borderLeft: "1px solid #f1f5f9",
                  borderRadius: "16px",
                  background: "#ffffff",
                  boxShadow: "0 12px 30px rgba(15, 23, 42, 0.08)",
                }}
              >
                <h2
                  style={{
                    marginTop: 0,
                    marginBottom: "1rem",
                    paddingBottom: "0.85rem",
                    borderBottom: "1px solid #e5e7eb",
                    fontSize: "1.65rem",
                    fontWeight: 700,
                    color: "#111827",
                  }}
                >
                  Espace trésorière
                </h2>
                <form onSubmit={handleAdminLogin}>
                  <div style={{ marginBottom: "1.25rem" }}>
                    <label
                      htmlFor="adminPassword"
                      style={{
                        display: "block",
                        marginBottom: "0.5rem",
                        fontWeight: 600,
                        fontSize: "0.95rem",
                        color: "#1f2937",
                      }}
                    >
                      Mot de passe
                    </label>
                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                      <input
                        type={showPassword ? "text" : "password"}
                        id="adminPassword"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "0.8rem 4.8rem 0.8rem 0.9rem",
                          border: "2px solid #1f2937",
                          borderRadius: "10px",
                          fontSize: "1rem",
                          outline: "none",
                          boxSizing: "border-box",
                        }}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                        style={{
                          position: "absolute",
                          right: "0.65rem",
                          background: "transparent",
                          border: "none",
                          color: "#374151",
                          fontSize: "0.85rem",
                          fontWeight: 600,
                          cursor: "pointer",
                          padding: "0.25rem 0.4rem",
                        }}
                      >
                        {showPassword ? "Masquer" : "Afficher"}
                      </button>
                    </div>
                  </div>
                  {passwordError && (
                    <div className="form-error" role="alert" style={{ marginBottom: "1rem" }}>
                      {passwordError}
                    </div>
                  )}
                  <button
                    type="submit"
                    style={{
                      width: "100%",
                      padding: "0.85rem 1.2rem",
                      backgroundColor: "#f97316",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: "10px",
                      fontSize: "1rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Se connecter
                  </button>
                </form>
              </div>
            ) : (
              <>
                {/* En-tête de la liste des payants et actions rapides */}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                    marginBottom: "1.25rem",
                  }}
                >
                  <div>
                    <h2 style={{ margin: 0 }}>
                      {adminFilter === "rejected"
                        ? "AEGCM-ADMIN Cotisations rejetées"
                        : "AEGCM-ADMIN Liste des payants"}
                    </h2>
                    <p style={{ margin: "0.25rem 0 0", opacity: 0.8 }}>
                      {filteredPayants.length} entrée(s) — Total :{" "}
                      <strong>{totalMontantAdmin.toLocaleString("fr-FR")} F</strong>
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                    <button type="button" className="nav-btn" onClick={loadPayants}>
                      Actualiser
                    </button>
                    <button
                      type="button"
                      className="nav-btn active"
                      onClick={exportPayantsExcel}
                      disabled={filteredPayants.length === 0}
                    >
                      Télécharger Excel (CSV)
                    </button>
                    <button type="button" className="nav-btn" onClick={handleAdminLock}>
                      Verrouiller
                    </button>
                    <button type="button" className="nav-btn" onClick={() => goTo("home")}>
                      Retour à l&apos;accueil
                    </button>
                  </div>
                </div>

                {adminError && (
                  <div className="form-error" role="alert" style={{ marginBottom: "1rem" }}>
                    {adminError}
                  </div>
                )}

                {/* Filtres par type de cotisation, onglet rejetées et barre de recherche */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", marginBottom: "1rem" }}>
                  <button
                    type="button"
                    className={`nav-btn${adminFilter === "all" ? " active" : ""}`}
                    onClick={() => setAdminFilter("all")}
                  >
                    Tous
                  </button>
                  <button
                    type="button"
                    className={`nav-btn${adminFilter === "etudiant" ? " active" : ""}`}
                    onClick={() => setAdminFilter("etudiant")}
                  >
                    Cotisations Étudiants
                  </button>
                  <button
                    type="button"
                    className={`nav-btn${adminFilter === "bureau" ? " active" : ""}`}
                    onClick={() => setAdminFilter("bureau")}
                  >
                    Cotisations membre du Bureau
                  </button>
                  <button
                    type="button"
                    className={`nav-btn${adminFilter === "rejected" ? " active" : ""}`}
                    style={
                      adminFilter === "rejected"
                        ? { backgroundColor: "#dc2626", color: "#ffffff", borderColor: "#dc2626" }
                        : { borderColor: "#dc2626", color: "#dc2626" }
                    }
                    onClick={() => setAdminFilter("rejected")}
                  >
                    Cotisations rejetées ({rejectedCount})
                  </button>
                  <input
                    type="text"
                    placeholder="Rechercher nom, prénom, filière, mois, Wave..."
                    value={adminSearch}
                    onChange={(e) => setAdminSearch(e.target.value)}
                    style={{ flex: "1 1 240px", padding: "0.5rem 0.75rem" }}
                  />
                </div>

                {/* Tableau récapitulatif des payants */}
                {loadingPayants ? (
                  <p>Chargement de la liste...</p>
                ) : filteredPayants.length === 0 ? (
                  <p>
                    {adminFilter === "rejected"
                      ? "Aucune cotisation rejetée pour le moment."
                      : "Aucun payant enregistré pour le moment."}
                  </p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Date</th>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Membre</th>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Détail</th>
                          <th style={{ textAlign: "right", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Montant</th>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Wave (Payeur)</th>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>ID Transaction</th>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Statut</th>
                          <th style={{ textAlign: "left", padding: "0.6rem", borderBottom: "1px solid #ccc" }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPayants.map((item, idx) => {
                          const fullName =
                            `${item.lastName || item.nom || ""} ${item.firstName || item.prenom || ""}`.trim() ||
                            item.member ||
                            "-";
                          const monthsText = Array.isArray(item.months)
                            ? item.months.join(", ")
                            : item.months || "-";
                          const refCode = item.reference || item.ref || `AEGCM-${String(item.id || idx + 1).slice(-6)}`;
                          const txId = item.transactionId || item.txId || item.idTransaction || "";
                          const amountVal = Number(item.montant ?? item.amount ?? 0) || 0;
                          const statusVal = String(item.status || "pending").toLowerCase();
                          const rowKey = refCode || txId || String(item.id ?? idx);
                          const isUpdating = updatingKey === rowKey;
                          const paymentDateText = formatPaymentDate(getItemRawDate(item));

                          return (
                            <tr key={item.id ?? idx}>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee" }}>
                                <div>{paymentDateText}</div>
                                <small style={{ opacity: 0.75 }}>{refCode}</small>
                                {statusVal === "rejected" && item.rejectedAt && (
                                  <div style={{ fontSize: "0.75rem", color: "#dc2626" }}>
                                    Rejetée le {formatPaymentDate(item.rejectedAt)}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee" }}>
                                <div><strong>{fullName}</strong></div>
                                {item.filiere && <small style={{ opacity: 0.75 }}>{item.filiere}</small>}
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee" }}>
                                <div>{item.type || item.category || "-"}</div>
                                <small style={{ opacity: 0.75 }}>{monthsText}</small>
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee", textAlign: "right" }}>
                                <strong>{amountVal.toLocaleString("fr-FR")} F</strong>
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee" }}>
                                {item.waveNumber || item.payerWave || item.wave || "-"}
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee" }}>
                                {txId || "-"}
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee", whiteSpace: "nowrap" }}>
                                <span
                                  style={{
                                    display: "inline-block",
                                    padding: "0.2rem 0.55rem",
                                    borderRadius: "999px",
                                    fontSize: "0.78rem",
                                    fontWeight: 600,
                                    backgroundColor:
                                      statusVal === "validated"
                                        ? "#dcfce7"
                                        : statusVal === "rejected"
                                        ? "#fee2e2"
                                        : "#fef3c7",
                                    color:
                                      statusVal === "validated"
                                        ? "#166534"
                                        : statusVal === "rejected"
                                        ? "#991b1b"
                                        : "#92400e",
                                  }}
                                >
                                  {statusVal === "validated"
                                    ? "Validée"
                                    : statusVal === "rejected"
                                    ? "Rejetée"
                                    : "En attente"}
                                </span>
                              </td>
                              <td style={{ padding: "0.6rem", borderBottom: "1px solid #eee", whiteSpace: "nowrap" }}>
                                {statusVal !== "validated" && (
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() => updatePaymentStatus(item, "validated")}
                                    style={{
                                      marginRight: "0.35rem",
                                      padding: "0.35rem 0.65rem",
                                      backgroundColor: "#16a34a",
                                      color: "#ffffff",
                                      border: "none",
                                      borderRadius: "6px",
                                      fontSize: "0.8rem",
                                      fontWeight: 600,
                                      cursor: isUpdating ? "not-allowed" : "pointer",
                                      opacity: isUpdating ? 0.6 : 1,
                                    }}
                                  >
                                    Valider
                                  </button>
                                )}
                                {statusVal !== "rejected" && (
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() => updatePaymentStatus(item, "rejected")}
                                    style={{
                                      padding: "0.35rem 0.65rem",
                                      backgroundColor: "#dc2626",
                                      color: "#ffffff",
                                      border: "none",
                                      borderRadius: "6px",
                                      fontSize: "0.8rem",
                                      fontWeight: 600,
                                      cursor: isUpdating ? "not-allowed" : "pointer",
                                      opacity: isUpdating ? 0.6 : 1,
                                    }}
                                  >
                                    Rejeter
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {/* Pied de page compact sur fond noir avec accès WhatsApp */}
      <footer
        style={{
          marginTop: "2rem",
          backgroundColor: "#111827",
          color: "#ffffff",
          borderTop: "3px solid #ea580c",
          padding: "1.25rem 1.5rem 0.9rem",
          fontSize: "0.88rem",
        }}
      >
        <div
          style={{
            maxWidth: "1040px",
            margin: "0 auto",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "1rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <Image
                src="/logo-aegcm.jpeg"
                alt="Logo AEGCM"
                width={44}
                height={44}
                style={{ borderRadius: "8px", objectFit: "cover" }}
              />
              <div>
                <div style={{ fontWeight: 700, color: "#ffffff" }}>AEGCM — ESETEC YAMOUSSOUKRO</div>
                <div style={{ color: "#d1d5db", fontSize: "0.82rem" }}>
                  WhatsApp : {WHATSAPP_DISPLAY} • Wave : {NUMERO_WAVE}
                </div>
              </div>
            </div>

            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                backgroundColor: "#ea580c",
                color: "#ffffff",
                textDecoration: "none",
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
                fontWeight: 600,
                fontSize: "0.82rem",
              }}
            >
              WhatsApp AEGCM Bureau Exécutif
            </a>
          </div>

          <div
            style={{
              textAlign: "center",
              paddingTop: "0.65rem",
              borderTop: "1px solid #374151",
              fontSize: "0.78rem",
              color: "#9ca3af",
            }}
          >
            Copyright © 2026 par AEGCM — Tous droits réservés
          </div>
        </div>
      </footer>
    </>
  );
}
