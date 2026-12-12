const PRESETS = [
  ["4:3", "4:3"],
  ["5:4", "5:4"],
  ["3:2", "3:2"],
  ["16:10", "16:10"],
  ["1:1", "1:1 (square)"],
  ["2:1", "2:1"],
  ["21:9", "21:9"],
  ["2.35:1", "2.35:1"],
  ["2.39:1", "2.39:1"],
  ["9:16", "9:16 (vertical)"]
];

function fill(select, firstOptions, prefix) {
  const add = (value, text) => {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    select.appendChild(o);
  };
  firstOptions.forEach(([v, t]) => add(v, t));
  PRESETS.forEach(([v, t]) => add(v, prefix + t));
  add("custom", "Custom ratio…");
}

const $ = (id) => document.getElementById(id);
const preset = $("preset");
const fallback = $("fallback");

fill(preset, [["auto", "Auto (detect black bars)"], ["stretch", "Stretch to screen"]], "Fake ");
fill(fallback, [["none", "None"]], "");

function showBoxes() {
  $("customBox").style.display = preset.value === "custom" ? "block" : "none";
  $("fallbackBox").style.display = fallback.value === "custom" ? "block" : "none";
}

const DEFAULTS = {
  enabled: true,
  preset: "auto",
  custom: "",
  fallback: "none",
  fallbackCustom: "",
  hideWatermark: true,
  animate: true,
  performance: false,
  mono: false
};

chrome.storage.local.get(DEFAULTS, (d) => {
  $("enabled").checked = d.enabled;
  $("animate").checked = d.animate;
  $("hideWatermark").checked = d.hideWatermark;
  $("performance").checked = d.performance;
  $("mono").checked = d.mono;
  $("animate").disabled = d.performance;
  preset.value = d.preset;
  $("custom").value = d.custom;
  fallback.value = d.fallback;
  $("fallbackCustom").value = d.fallbackCustom;
  showBoxes();
});

["enabled", "animate", "hideWatermark", "performance", "mono"].forEach((id) => {
  $(id).addEventListener("change", () => chrome.storage.local.set({ [id]: $(id).checked }));
});

$("performance").addEventListener("change", () => {
  $("animate").disabled = $("performance").checked;
});

["preset", "fallback"].forEach((id) => {
  $(id).addEventListener("change", () => {
    showBoxes();
    chrome.storage.local.set({ [id]: $(id).value });
  });
});

["custom", "fallbackCustom"].forEach((id) => {
  $(id).addEventListener("input", () => chrome.storage.local.set({ [id]: $(id).value }));
});
