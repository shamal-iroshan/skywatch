// Embeds the Google Form that collects Skywatch feedback, pre-filling the app
// version and operating system when the app opened this page
// (feedback.html?version=1.0.2&os=macOS).
//
// To connect a form, fill in FORM below:
//   id      – from the form's "Send" › link: docs.google.com/forms/d/e/<id>/viewform
//   entries – from a pre-filled link (form ⋮ › Get pre-filled link): the numbers in
//             entry.<number>=… for the "App version" and "Operating system" questions.
// Leave an entry "" to skip pre-filling that question.

const FORM = {
  id: "1FAIpQLSfR6MyBrzGeNWkNA9Uc2cSbWDAeNPIMd6vD7RKEELTGAMeUDQ",
  entries: { version: "390261959", os: "1827494843" },
};

const FORM_ID_PATTERN = /^[\w-]{20,}$/;
const ENTRY_PATTERN = /^\d+$/;

function formUrl(embedded) {
  const url = new URL(`https://docs.google.com/forms/d/e/${FORM.id}/viewform`);
  if (embedded) url.searchParams.set("embedded", "true");
  const params = new URLSearchParams(window.location.search);
  let prefilled = false;
  for (const [field, entry] of Object.entries(FORM.entries)) {
    const value = params.get(field);
    if (!value || !ENTRY_PATTERN.test(entry)) continue;
    url.searchParams.set(`entry.${entry}`, value.slice(0, 40));
    prefilled = true;
  }
  if (prefilled) url.searchParams.set("usp", "pp_url");
  return url.toString();
}

if (FORM_ID_PATTERN.test(FORM.id)) {
  document.getElementById("feedback-form").src = formUrl(true);
  document.getElementById("feedback-direct").href = formUrl(false);
  document.getElementById("feedback-frame").hidden = false;
  document.getElementById("feedback-fallback").hidden = false;
  document.getElementById("feedback-pending").hidden = true;
}
