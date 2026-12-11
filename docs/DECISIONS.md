# Αποφάσεις

## 2026-12-12: Επόμενο βήμα: δοκιμή με Tauri, σε Windows PC

**Κατάσταση τώρα.** Η v1 είναι σε Electron (branch `cat-v1`). Δουλεύει, αλλά το
exe είναι ~115 MB, γιατί κουβαλάει ολόκληρο τον Chromium. Το web demo τρέχει στο
EasyPanel (`app/paidi` → https://app-paidi.xadp6y.easypanel.host).

**Απόφαση.** Η δουλειά συνεχίζεται στο Windows PC, για να δοκιμαστεί η
μετάβαση σε **Tauri 2**. Εκεί μπορεί να τρέξει και να ελεγχθεί η εφαρμογή σε
πραγματικά Windows. Από το otg container (Linux arm64) δεν γίνεται: εκεί ούτε
βλέπουμε το διάφανο παράθυρο ούτε χτίζεται installer.

**Γιατί Tauri και όχι .NET.**
- Το Tauri χρησιμοποιεί το WebView2 που έχουν ήδη τα Windows 10/11, οπότε το exe
  βγαίνει ~5–10 MB αντί για ~115 MB.
- Το `app/cat.js`, το `app/index.html` και το `app/sprites.js` μένουν όπως είναι.
  Αλλάζει μόνο το «κέλυφος»: το `app/main.js` και το `app/preload.js` γίνονται
  Rust.
- Το .NET (WinForms/WPF) θα ήθελε ξαναγράψιμο όλης της λογικής σε C#. Και πάλι
  θα έβγαινε είτε exe που θέλει εγκατεστημένο .NET runtime, είτε self-contained
  ~50–70 MB. Το κρατάμε ως εναλλακτική αν το Tauri δεν τα καταφέρει.

**Τι πρέπει να αντιστοιχίσει το Tauri κέλυφος** (ό,τι κάνει σήμερα το `app/main.js`):
- Διάφανο παράθυρο χωρίς πλαίσιο, πάντα από πάνω, εκτός taskbar, που δεν παίρνει focus.
- Μέγεθος ίσο με την κύρια οθόνη, 1px πιο κοντό. Αν είναι ακριβώς όσο η οθόνη,
  τα Windows νομίζουν ότι τρέχει fullscreen εφαρμογή και κόβουν τις ειδοποιήσεις.
- Click-through. Στο Electron γίνεται με `setIgnoreMouseEvents(true, {forward:true})`.
  Το Tauri δεν προωθεί το mousemove όσο το παράθυρο αγνοεί το ποντίκι, οπότε:
  το Rust ρωτάει τη θέση του κέρσορα (~30 Hz) και τη στέλνει στη σελίδα
  (event `cursor`). Η σελίδα κάνει hit test στα pixel της γάτας και ζητά
  `set_ignore_cursor_events(false)` μόνο όσο ο κέρσορας είναι πάνω της. Αυτό το
  κομμάτι θέλει το περισσότερο τεστάρισμα.
- `geometry` → `{width, height, floor}`, όπου floor = κάτω άκρη του work area
  (= πάνω άκρη της γραμμής εργασιών). Να ξαναστέλνεται όταν αλλάζει η οθόνη.
- Tray με: Έλα εδώ, Ύπνος, Ξύπνα, Παιχνίδι, Κυνηγάει το ποντίκι, Μέγεθος,
  Ξεκινά με τα Windows (plugin autostart), Έξοδος. Ρυθμίσεις σε
  `settings.json` στο app data.
- Μία μόνο instance (plugin single-instance).
- Ανά λίγα δευτερόλεπτα ξανά always-on-top, γιατί η γραμμή εργασιών μπορεί να
  βρεθεί από πάνω.

Το `cat.js` μιλάει μόνο με το `window.pet` (`setIgnoreMouse`, `onCursor`,
`onGeometry`, `onSettings`, `onCommand`). Αρκεί ένα νέο `preload` σε JS που
υλοποιεί το ίδιο API με `@tauri-apps/api` (`invoke` / `listen`).

**Τι μετράμε για να αποφασίσουμε** Electron ή Tauri: μέγεθος exe, μνήμη στο Task
Manager, αν περνάνε σωστά τα κλικ γύρω από τη γάτα, αν η γάτα φαίνεται πάνω από
fullscreen παράθυρα και πάνω από τη γραμμή εργασιών, και αν διατηρείται η διαφάνεια.

**Ανοιχτό.** Το `cat-v1` δεν έχει μπει στο `main`.
