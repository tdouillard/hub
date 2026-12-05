// Public values only (the publishable key is meant for browsers). Edit here, then deploy.
window.HUB_CONFIG = {
  supabaseUrl: "https://mjmgvomutmbvrkipszlv.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1qbWd2b211dG1idnJraXBzemx2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM2MTgxMjcsImV4cCI6MjEwOTE5NDEyN30.meGuBkjuAMx0v0bogTmJ7KThp_fQC6Uy2nUkWhZUEJM",
  expensesUrl: "https://expenses.tdouillard.fr/",
  libraryUrl: "https://library.tdouillard.fr/",
  // Expenses has no deep link to its Access section (it is a view inside the app), so this opens the app.
  accessAdminUrl: "https://expenses.tdouillard.fr/",
  // OAuth client ids of the apps (public values), keyed by app id. Placeholders until the platform
  // `oauth:clients` step has created them; the consent page refuses every request until they are set.
  oauthClients: {
    expenses: "REPLACE_WITH_EXPENSES_CLIENT_ID",
    library: "REPLACE_WITH_LIBRARY_CLIENT_ID",
  },
  // Local hosts allowed as redirect targets for development clients only (never in production).
  devRedirectHosts: ["localhost", "127.0.0.1"],
};
