// Settings for the CE hiring page. Edit these, then push to GitHub.
window.CE_CONFIG = {
  // The Apps Script web app URL (Deploy > Manage deployments > Web app URL, ends in /exec).
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwjrQlS0i4tF6GywnbCC3UNfDvU7N_CGGUC7n8KolPThXnyhPACzGLkm1TNvq-tpzoI/exec',

  JD_URL: 'https://browserstack.wd3.myworkdayjobs.com/External?q=Customer%20Engineering&jobFamilyGroup=0cb9174e33c91001910d5be935330000',
  FORM_URL: 'https://docs.google.com/forms/d/e/1FAIpQLScqk4e1qz3uIJssyHWlt648w5Q7uaN-Qs1je4Qnbrz3-QpzQA/viewform',

  // Optional: the form's email question ID, e.g. 'entry.123456789', so the form opens with the email filled in.
  // Find it with the form's "Get pre-filled link" menu.
  FORM_EMAIL_ENTRY: '',

  MAX_SECONDS: 120,
  MAX_UPLOAD_MB: 30 // keep in step with MAX_BYTES in apps-script/Code.gs
};
