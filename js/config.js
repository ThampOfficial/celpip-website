// Public settings for the website. The publishable key is meant to be public (security comes from
// Row Level Security in the database). Never put a secret key (sb_secret_… / service_role) here.
window.CELPIP_CONFIG = {
  SUPABASE_URL: 'https://kalgxmffiwusgoznoyea.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_SKO41JKOMmrGF1GboCOVkA_oSgYVsQf', // publishable key (or legacy anon key)
  SITE_URL: 'https://thampofficial.github.io/celpip-website/',
  GOOGLE_LOGIN: false,       // set to true after Google sign-in is enabled in Supabase (SETUP.md step 4)
  PRICES: { credits: '$4.99', creditsCount: 10, sub: '$9.99' }, // display only; real prices are set in Stripe
};
