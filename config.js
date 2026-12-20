// Backend settings for the Dawnce portal and app.
//
// Live backend: Supabase project "dawnce" (Mumbai), owned by the team Gmail.
// Add ?demo=1 to any page URL for the demo with sample data on this device;
// ?demo=0 goes back to live. Leave supabaseUrl empty to run demo-only.
//
// The key below is the project's "publishable" key, meant to be public:
// Row Level Security in ../supabase/schema.sql decides what each user can
// read and write. Never put the secret or service_role key here.
export const CONFIG = {
  supabaseUrl: 'https://trtaaevtdwvswihrtxdk.supabase.co',
  supabaseAnonKey: 'sb_publishable_S05CAJ6H9VNwrqo1Rq4euA_enQ4y5nf',
  programName: 'Dawnce',
  brandName: 'Locker Tamizh',
  timeZone: 'Asia/Kolkata',
  maxVideoMB: 60,
  // Web push to the coach portal: the public half of the VAPID pair (the private half is a server secret).
  vapidPublicKey: 'BE481Kht0tPCazS3x_UweqYQhI1q1PXGIPDbOgIOhT3_RREDQpkZV_2_OMEvD6EE6yQR1w-mNvODhAfD8prqLZQ',
};
