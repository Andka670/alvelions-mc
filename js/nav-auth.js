/* Navbar publik (index.html, store.html): jika sudah login, sembunyikan
   "Masuk" dan ubah tombol "Daftar" menjadi Dashboard / Panel admin. */
(async () => {
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;

    const { data: p } = await supabaseClient
      .from("users_profile").select("role").eq("id", session.user.id).maybeSingle();
    const isAdmin = !!p && p.role === "admin";

    const btn = document.getElementById("acctBtn");
    if (btn) {
      btn.href = isAdmin ? "admin.html" : "dashboard.html";
      btn.textContent = isAdmin ? "Panel admin" : "Dashboard";
    }
    document.querySelectorAll('.nav a[href="login.html"], .nav a[href="register.html"]')
      .forEach(a => { a.hidden = true; a.style.display = "none"; });
  } catch (e) { /* biarkan tampilan default */ }
})();
