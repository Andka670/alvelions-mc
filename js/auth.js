/* Tujuan redirect setelah login (mis. ?next=checkout.html?add=ID).
   Hanya halaman internal yang diizinkan agar tidak jadi open redirect. */
function getSafeNext() {
    const next = new URLSearchParams(location.search).get("next") || "";
    return /^(checkout|store)\.html(\?[\w=&%.\-]*)?$/.test(next) ? next : null;
}

document.addEventListener("DOMContentLoaded", () => {
    const next = getSafeNext();
    if (!next) return;
    document.querySelectorAll('a[href="login.html"], a[href="register.html"]').forEach(a => {
        a.href = a.getAttribute("href") + "?next=" + encodeURIComponent(next);
    });
});

async function register() {
    const username = document.getElementById("username").value.trim();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const message = document.getElementById("message");

    if (!username || !email || !password) {
        message.style.color = "#ef4444";
        message.textContent = "Semua kolom wajib diisi!";
        return;
    }

    message.style.color = "#facc15";
    message.textContent = "Sedang mendaftarkan...";

    // 1. Daftar ke Supabase Auth
    const { data, error } = await supabaseClient.auth.signUp({
        email: email,
        password: password,
        options: { data: { username: username } }
    });

    if (error) {
        message.style.color = "#ef4444";
        message.textContent = error.message;
        return;
    }

    // 2. Insert ke users_profile
    if (data.user) {
        const { error: profileError } = await supabaseClient
            .from('users_profile')
            .insert([{ 
                id: data.user.id, 
                username: username, 
                role: 'user' 
            }]);

        if (profileError) {
            console.error("Error insert ke profile:", profileError);
            message.style.color = "#ef4444";
            message.textContent = "Gagal membuat profil: " + profileError.message;
            return;
        }
    }

    // --- TAMBAHKAN BAGIAN INI ---
    message.style.color = "#22c55e";
    message.textContent = "Registrasi berhasil! Mengalihkan ke halaman login...";
    
    // Memberikan jeda 1.5 detik agar user sempat membaca pesan sukses
    setTimeout(() => {
        const next = getSafeNext();
        window.location.href = "login.html" + (next ? "?next=" + encodeURIComponent(next) : "");
    }, 1500); 
}

async function login() {
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const messageElement = document.getElementById('message');

    // Reset status pesan
    messageElement.style.color = "white";
    messageElement.innerText = "Sedang memproses...";

    try {
        // 1. Proses Sign In ke Supabase Auth
        const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({
            email: email,
            password: password,
        });

        if (authError) throw authError;

        if (authData.user) {
            // 2. Ambil data role dari tabel users_profile menggunakan ID user yang baru login
            const { data: profile, error: profileError } = await supabaseClient
                .from('users_profile')
                .select('role')
                .eq('id', authData.user.id) // sesuaikan nama kolom id jika di database Anda berbeda (misal: 'user_id')
                .single();

            if (profileError) {
                throw new Error("Gagal memuat profil pengguna: " + profileError.message);
            }

            messageElement.style.color = "#22c55e"; // warna hijau sukses
            messageElement.innerText = "Login berhasil! Mengalihkan...";

            // 3. Pengalihan halaman sesuai data dari tabel
            if (profile && profile.role === "admin") {
                window.location.replace("admin.html");
            } else {
                window.location.replace(getSafeNext() || "dashboard.html");
            }
        }
    } catch (error) {
        console.error(error);
        messageElement.style.color = "#ef4444"; // warna merah error
        const msg = String(error.message || "");
        if (error.code === "invalid_credentials" || /invalid login credentials/i.test(msg)) {
            messageElement.innerText = "Email atau password Anda salah.";
        } else if (/email not confirmed/i.test(msg)) {
            messageElement.innerText = "Email belum diverifikasi. Cek inbox email Anda.";
        } else {
            messageElement.innerText = msg || "Terjadi kesalahan saat login.";
        }
    }
}
