// Connect the site to your Supabase project.
// Find both values in Supabase > Settings > API Keys (the project URL is also in the "Connect" dialog).
// Use the PUBLISHABLE key (starts with sb_publishable_). It is meant to be public, so it is safe here.
// An older project may show an "anon" key instead; that works too until Supabase retires it.
// Never put a secret key (sb_secret_...) or a service_role key in this file.
window.APP_CONFIG = {
  supabaseUrl: 'https://rhsysndktwsmbspxcwdu.supabase.co',      // e.g. https://abcdefgh.supabase.co
  supabaseAnonKey: 'sb_publishable_dyjHLoyvcyAQ9fyNTiO1Vg_6uyqcSIO'      // e.g. sb_publishable_...
};
