// Public values only (the publishable key is meant for browsers). Edit here, then deploy.
// The apps and projects are not here: they are listed in apps.json (the registry).
window.HUB_CONFIG = {
  supabaseUrl: "https://mjmgvomutmbvrkipszlv.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1qbWd2b211dG1idnJraXBzemx2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM2MTgxMjcsImV4cCI6MjEwOTE5NDEyN30.meGuBkjuAMx0v0bogTmJ7KThp_fQC6Uy2nUkWhZUEJM",
  // Where platform admins go for "Manage access". It is an app's root page: the app has no deep link to its Access section.
  accessAdminUrl: "https://expenses.tdouillard.fr/",
  // Local hosts allowed as redirect targets for development clients only (never in production).
  devRedirectHosts: ["localhost", "127.0.0.1"],
};
