// Local browser persistence for saved "My Closet" entries.
const STORAGE_KEY = "fitmatch-closet-v1";
const CM_PER_SIZE_UNIT = 0.8;
const FEEDBACK_ADJUST_CM = {
  tight: 0.2,
  perfect: 0,
  roomy: -0.2,
};

const SIZE_LABELS = {
  us_m: "US Men's",
  us_w: "US Women's",
  uk: "UK",
  eu: "EU",
  cm: "CM",
};

const WIDTH_SCORE = {
  narrow: -1,
  standard: 0,
  wide: 1,
};

const dom = {
  currentBrand: document.getElementById("current-brand"),
  currentModel: document.getElementById("current-model"),
  currentSystem: document.getElementById("current-size-system"),
  currentSizeValue: document.getElementById("current-size-value"),
  currentForm: document.getElementById("current-shoe-form"),
  currentBrandOptions: document.getElementById("current-brand-options"),
  currentModelOptions: document.getElementById("current-model-options"),
  targetBrand: document.getElementById("target-brand"),
  targetModel: document.getElementById("target-model"),
  targetForm: document.getElementById("target-shoe-form"),
  targetBrandOptions: document.getElementById("target-brand-options"),
  targetModelOptions: document.getElementById("target-model-options"),
  preferredOutputSystem: document.getElementById("preferred-output-system"),
  addClosetButton: document.getElementById("add-closet-btn"),
  closetList: document.getElementById("closet-list"),
  statusMessage: document.getElementById("status-message"),
  resultPanel: document.getElementById("result-panel"),
  confidenceText: document.getElementById("confidence-text"),
  targetShoeTitle: document.getElementById("target-shoe-title"),
  recommendedSizeMain: document.getElementById("recommended-size-main"),
  eqUsm: document.getElementById("eq-usm"),
  eqUsw: document.getElementById("eq-usw"),
  eqUk: document.getElementById("eq-uk"),
  eqEu: document.getElementById("eq-eu"),
  eqCm: document.getElementById("eq-cm"),
  lengthMatch: document.getElementById("length-match"),
  widthMatch: document.getElementById("width-match"),
  fitNotes: document.getElementById("fit-notes"),
};

let shoes = [];
let closet = [];

init();

async function init() {
  try {
    // Load the local data file so the app stays 100% static-host friendly.
    const response = await fetch("./shoes.json");
    const payload = await response.json();
    shoes = payload.shoes ?? [];
    if (!Array.isArray(shoes) || shoes.length === 0) {
      throw new Error("No shoe data available.");
    }

    closet = loadCloset();
    hydrateBrands();
    hydrateModelOptions("current");
    hydrateModelOptions("target");
    renderCloset();
    bindEvents();
    setStatus("FitMatch loaded. Add shoes to your closet to begin.", "success");
  } catch (error) {
    setStatus(
      "Unable to load shoe data. Ensure shoes.json is available in this folder.",
      "error",
    );
    console.error(error);
  }
}

function bindEvents() {
  dom.currentBrand.addEventListener("input", () => hydrateModelOptions("current"));
  dom.targetBrand.addEventListener("input", () => hydrateModelOptions("target"));

  dom.addClosetButton.addEventListener("click", addCurrentShoeToCloset);
  dom.targetForm.addEventListener("submit", handleRecommendation);
  dom.closetList.addEventListener("click", removeClosetItem);
}

function hydrateBrands() {
  const brands = [...new Set(shoes.map((shoe) => shoe.brand))].sort();
  dom.currentBrandOptions.innerHTML = brands.map((brand) => `<option value="${brand}"></option>`).join("");
  dom.targetBrandOptions.innerHTML = brands.map((brand) => `<option value="${brand}"></option>`).join("");
}

function hydrateModelOptions(scope) {
  const brandValue = scope === "current" ? dom.currentBrand.value : dom.targetBrand.value;
  const datalist = scope === "current" ? dom.currentModelOptions : dom.targetModelOptions;
  const normalizedBrand = normalize(brandValue);

  // Model options are filtered by brand when brand is present, otherwise all models show.
  const filtered = shoes
    .filter((shoe) => !normalizedBrand || normalize(shoe.brand) === normalizedBrand)
    .sort((a, b) => a.model.localeCompare(b.model))
    .map(
      (shoe) =>
        `<option value="${shoe.model}" label="${shoe.brand} • ${shoe.category}"></option>`,
    );

  datalist.innerHTML = filtered.join("");
}

function addCurrentShoeToCloset() {
  const brand = dom.currentBrand.value.trim();
  const model = dom.currentModel.value.trim();
  const sizeSystem = dom.currentSystem.value;
  const sizeValue = Number(dom.currentSizeValue.value);
  const fitFeedback = getSelectedFitFeedback();
  const shoe = findShoe(brand, model);

  if (!shoe) {
    setStatus("Select a valid Brand + Model from the dataset before adding.", "error");
    return;
  }

  if (!Number.isFinite(sizeValue) || sizeValue <= 0) {
    setStatus("Enter a valid numeric size value.", "error");
    return;
  }

  const cm = sizeToCm(shoe, sizeSystem, sizeValue);
  if (!Number.isFinite(cm)) {
    setStatus("That size is outside this model's available chart range.", "error");
    return;
  }

  closet.push({
    closetId: crypto.randomUUID(),
    shoeId: shoe.id,
    brand: shoe.brand,
    model: shoe.model,
    sizeSystem,
    sizeValue,
    fitFeedback,
    cm,
  });

  persistCloset();
  renderCloset();
  dom.currentForm.reset();
  dom.currentSystem.value = "us_m";
  setDefaultFitFeedback();
  hydrateModelOptions("current");
  setStatus("Shoe added to your closet.", "success");
}

function handleRecommendation(event) {
  event.preventDefault();

  const brand = dom.targetBrand.value.trim();
  const model = dom.targetModel.value.trim();
  const preferredOutput = dom.preferredOutputSystem.value;
  const targetShoe = findShoe(brand, model);

  if (!targetShoe) {
    setStatus("Select a valid target Brand + Model from the dataset.", "error");
    return;
  }

  if (closet.length === 0) {
    setStatus("Add at least one current shoe to your closet first.", "error");
    return;
  }

  // Estimate the user's true-foot baseline from all closet entries.
  const baselineCm = buildBaselineFootLengthCm();
  if (!Number.isFinite(baselineCm)) {
    setStatus("Could not estimate baseline foot length from closet entries.", "error");
    return;
  }

  // Apply target model length quirk to convert baseline foot length into target size.
  const recommendedCm = baselineCm - targetShoe.length_offset * CM_PER_SIZE_UNIT;
  const recommendedRow = closestChartRowByCm(targetShoe, recommendedCm);
  if (!recommendedRow) {
    setStatus("Could not map recommendation to the target shoe's chart.", "error");
    return;
  }

  renderRecommendation({
    targetShoe,
    baselineCm,
    recommendedRow,
    preferredOutput,
  });
  setStatus("Recommendation generated.", "success");
}

function renderRecommendation({ targetShoe, baselineCm, recommendedRow, preferredOutput }) {
  dom.resultPanel.hidden = false;
  dom.targetShoeTitle.textContent = `${targetShoe.brand} ${targetShoe.model}`;
  dom.confidenceText.textContent = `Built from ${closet.length} closet entr${
    closet.length === 1 ? "y" : "ies"
  }.`;

  const preferredValue =
    preferredOutput === "cm"
      ? formatNumber(recommendedRow.cm, 1)
      : formatNumber(recommendedRow[preferredOutput], 1);
  dom.recommendedSizeMain.textContent = `${SIZE_LABELS[preferredOutput]} ${preferredValue}`;

  dom.eqUsm.textContent = `US M ${formatNumber(recommendedRow.us_m, 1)}`;
  dom.eqUsw.textContent = `US W ${formatNumber(recommendedRow.us_w, 1)}`;
  dom.eqUk.textContent = `UK ${formatNumber(recommendedRow.uk, 1)}`;
  dom.eqEu.textContent = `EU ${formatNumber(recommendedRow.eu, 1)}`;
  dom.eqCm.textContent = `CM ${formatNumber(recommendedRow.cm, 1)}`;

  dom.lengthMatch.textContent = describeLengthMatch(targetShoe.length_offset, baselineCm, recommendedRow.cm);
  dom.widthMatch.textContent = describeWidthMatch(targetShoe.width_profile);
  dom.fitNotes.textContent = targetShoe.fit_notes;
}

function renderCloset() {
  if (closet.length === 0) {
    dom.closetList.innerHTML = `<li class="closet-item"><div><strong>No shoes yet.</strong><p>Add your first shoe above.</p></div></li>`;
    return;
  }

  dom.closetList.innerHTML = closet
    .map((item) => {
      return `<li class="closet-item">
        <div>
          <strong>${item.brand} ${item.model}</strong>
          <p>${SIZE_LABELS[item.sizeSystem]} ${formatNumber(item.sizeValue, 1)} • ${
            feedbackLabel(item.fitFeedback)
          }</p>
        </div>
        <button type="button" data-closet-id="${item.closetId}" aria-label="Remove item">
          Remove
        </button>
      </li>`;
    })
    .join("");
}

function removeClosetItem(event) {
  const button = event.target.closest("button[data-closet-id]");
  if (!button) return;
  const { closetId } = button.dataset;

  closet = closet.filter((item) => item.closetId !== closetId);
  persistCloset();
  renderCloset();
  setStatus("Shoe removed from closet.", "success");
}

function buildBaselineFootLengthCm() {
  const baselines = closet
    .map((entry) => {
      const shoe = shoes.find((candidate) => candidate.id === entry.shoeId);
      if (!shoe) return null;

      // Move from worn-shoe length to baseline foot length, then tune with fit feedback.
      const lengthAdjusted = entry.cm + shoe.length_offset * CM_PER_SIZE_UNIT;
      const comfortAdjusted = lengthAdjusted + (FEEDBACK_ADJUST_CM[entry.fitFeedback] ?? 0);
      return comfortAdjusted;
    })
    .filter((value) => Number.isFinite(value));

  if (baselines.length === 0) return NaN;
  return baselines.reduce((sum, value) => sum + value, 0) / baselines.length;
}

function sizeToCm(shoe, sizeSystem, sizeValue) {
  if (sizeSystem === "cm") return sizeValue;
  const targetRow = closestChartRowBySystemValue(shoe, sizeSystem, sizeValue);
  if (!targetRow) return NaN;

  const distance = Math.abs(targetRow[sizeSystem] - sizeValue);
  if (distance > 0.75) return NaN;
  return targetRow.cm;
}

function closestChartRowBySystemValue(shoe, system, value) {
  return shoe.size_chart.reduce((closest, row) => {
    if (!closest) return row;
    const currentDiff = Math.abs(row[system] - value);
    const closestDiff = Math.abs(closest[system] - value);
    return currentDiff < closestDiff ? row : closest;
  }, null);
}

function closestChartRowByCm(shoe, cm) {
  return shoe.size_chart.reduce((closest, row) => {
    if (!closest) return row;
    return Math.abs(row.cm - cm) < Math.abs(closest.cm - cm) ? row : closest;
  }, null);
}

function describeLengthMatch(lengthOffset, baselineCm, recommendedCm) {
  const delta = recommendedCm - baselineCm;
  if (Math.abs(lengthOffset) <= 0.1) {
    return "True-to-size length profile. Recommended size aligns closely with your baseline.";
  }
  if (lengthOffset < 0) {
    return `Runs short (${formatNumber(Math.abs(lengthOffset), 1)} size). Recommendation sizes up ~${formatNumber(
      delta,
      1,
    )}cm to protect forefoot length.`;
  }
  return `Runs long (${formatNumber(lengthOffset, 1)} size). Recommendation trims ~${formatNumber(
    Math.abs(delta),
    1,
  )}cm for a secure lockdown.`;
}

function describeWidthMatch(targetWidthProfile) {
  const closetWidthScores = closet
    .map((item) => shoes.find((shoe) => shoe.id === item.shoeId))
    .filter(Boolean)
    .map((shoe) => WIDTH_SCORE[shoe.width_profile] ?? 0);

  if (closetWidthScores.length === 0) {
    return "Insufficient closet width data.";
  }

  const averageWidthScore =
    closetWidthScores.reduce((sum, value) => sum + value, 0) / closetWidthScores.length;
  const targetScore = WIDTH_SCORE[targetWidthProfile] ?? 0;
  const gap = targetScore - averageWidthScore;

  if (gap >= 0.6) {
    return "Target is wider than your typical pairs; expect extra toe-box room.";
  }
  if (gap <= -0.6) {
    return "Target is narrower than your typical pairs; secure fit but potentially snug in the midfoot.";
  }
  return "Width profile is close to your current rotation; toe-box feel should be familiar.";
}

function findShoe(brand, model) {
  const normalizedBrand = normalize(brand);
  const normalizedModel = normalize(model);
  return shoes.find(
    (shoe) => normalize(shoe.brand) === normalizedBrand && normalize(shoe.model) === normalizedModel,
  );
}

function normalize(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function getSelectedFitFeedback() {
  const selected = document.querySelector('input[name="fit-feedback"]:checked');
  return selected ? selected.value : "perfect";
}

function setDefaultFitFeedback() {
  const perfectOption = document.querySelector('input[name="fit-feedback"][value="perfect"]');
  if (perfectOption) perfectOption.checked = true;
}

function loadCloset() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error(error);
    return [];
  }
}

function persistCloset() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(closet));
}

function setStatus(message, kind = "") {
  dom.statusMessage.textContent = message;
  dom.statusMessage.classList.remove("error", "success");
  if (kind) dom.statusMessage.classList.add(kind);
}

function feedbackLabel(feedback) {
  if (feedback === "tight") return "Slightly Tight";
  if (feedback === "roomy") return "Slightly Roomy";
  return "Perfect Fit";
}

function formatNumber(value, decimals = 1) {
  return Number(value).toFixed(decimals).replace(/\.0$/, "");
}
