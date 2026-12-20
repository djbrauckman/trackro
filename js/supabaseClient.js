/**
 * supabaseClient.js
 * Single shared Supabase client, built from config.js.
 */

// Read before createClient, which strips the token from the URL. auth.js uses
// this to show the "new password" form after a reset link is clicked.
const IS_PASSWORD_RECOVERY = window.location.hash.includes('type=recovery');

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
