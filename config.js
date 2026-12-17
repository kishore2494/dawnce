// Backend settings for the Dawnce portal and app.
//
// Leave supabaseUrl empty to run in DEMO MODE: everything is stored in this
// browser only, with sample data, so the screens can be tried without a server.
//
// To go live, create a Supabase project, run ../supabase/schema.sql in its
// SQL editor, then paste the project URL and its "anon public" key here.
// The anon key is meant to be public: Row Level Security in schema.sql decides
// what each user can read and write. Never put the service_role key here.
export const CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  programName: 'Dawnce',
  brandName: 'Locker Tamizh',
  timeZone: 'Asia/Kolkata',
  maxVideoMB: 60,
};
