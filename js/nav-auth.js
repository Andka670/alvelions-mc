/* Navbar publik (index.html, store.html): jika sudah login, tombol akun
   menjadi Dashboard / Panel admin.
   - Desktop: tombol emas di kanan atas (#acctBtn).
   - HP (<=820px): tombol emas disembunyikan oleh CSS, jadi link "Masuk" di dalam
     menu diubah menjadi Dashboard / Panel admin (disembunyikan di desktop agar tidak dobel). */
(async () => {
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;

    const { data: p } = await supabaseClient
      .from("users_profile").select("role").eq("id", session.user.id).maybeSingle();
    const isAdmin = !!p && p.role === "admin";
    const href = isAdmin ? "admin.html" : "dashboard.html";
    const label = isAdmin ? "Panel admin" : "Dashboard";

    // Sudah login: link "Daftar" di menu HP tidak diperlukan.
    document.querySelectorAll(".nav a.nav-reg").forEach(a => a.remove());

    const btn = document.getElementById("acctBtn");
    if (btn) { btn.href = href; btn.textContent = label; }

    const navLink = document.querySelector('.nav a[href="login.html"]');
    if (navLink) {
      navLink.href = href;
      navLink.textContent = label;
      navLink.setAttribute("data-acct", "1");
      const st = document.createElement("style");
      st.textContent = "@media(min-width:821px){.nav a[data-acct]{display:none}}";
      document.head.appendChild(st);
    }
  } catch (e) { /* biarkan tampilan default */ }
})();
