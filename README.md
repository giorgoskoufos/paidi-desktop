# Paidi 🐾

Μια μικρή γάτα που ζει στην επιφάνεια εργασίας των Windows. Περπατάει, τρέχει,
πηδάει, τεντώνεται, παίζει, κοιμάται πάνω στη γραμμή εργασιών και κυνηγάει το
ποντίκι. Κλικ πάνω της = αντιδρά, ποντίκι ακίνητο πάνω της = χάδι, σύρσιμο = τη
σηκώνεις και την πετάς. Από το tray την ταΐζεις: εμφανίζεται ένα μπολάκι στη
γραμμή εργασιών και η γάτα τρέχει να φάει.

Υπάρχουν δύο «κελύφη» για την ίδια γάτα (`app/`): **Tauri** (`src-tauri/`,
portable exe ~4,4 MB) και **Electron** (`app/main.js`, ~115 MB). Σύγκριση στο
`docs/DECISIONS.md`.

## Πώς δουλεύει

- **Tauri** (`src-tauri/src/main.rs`): ένα μικρό διάφανο παράθυρο, όσο η γάτα,
  που μετακινείται μαζί της, και ένα δεύτερο για το μπολάκι, που υπάρχει μόνο
  όσο υπάρχει φαγητό. Δεν παίρνουν focus (`focusable: false`). Ένα thread στέλνει
  τη θέση του κέρσορα στη σελίδα (~60 Hz), γιατί όσο περνάνε τα κλικ η σελίδα δεν
  βλέπει το ποντίκι. Η γέφυρα προς το `cat.js` είναι το `app/tauri-bridge.js`.
- **Πολλές οθόνες (Tauri):** η γάτα ζει σε μία οθόνη, το «σπίτι» της. Αν τη
  σύρεις και την αφήσεις σε άλλη οθόνη, εκείνη γίνεται το σπίτι της και τη
  θυμάται και στην επόμενη εκκίνηση (`monitor` στο `settings.json`). Αν η οθόνη
  αποσυνδεθεί, η γάτα πάει στην κύρια.
- **Electron**: ένα διάφανο, χωρίς πλαίσιο, always-on-top παράθυρο σε όλη την
  κύρια οθόνη (`app/main.js`). Δεν παίρνει ποτέ focus, δεν φαίνεται στη γραμμή
  εργασιών, και τα κλικ περνάνε από μέσα του (`setIgnoreMouseEvents`). Μόνο όταν
  ο κέρσορας είναι πάνω στα pixel της γάτας το παράθυρο δέχεται το ποντίκι.
- Το «πάτωμα» είναι η πάνω άκρη της γραμμής εργασιών (`workArea`).
- Η συμπεριφορά (`app/cat.js`) είναι μια state machine: idle, sit, walk, run,
  hop/jump, play, stretch, drowsy → sleep → wake, chase (κυνήγι ποντικιού με
  πήδημα), pet, held, fall. Η «ενέργεια» πέφτει με τον χρόνο και η γάτα κοιμάται.
- Εικονίδιο στο system tray: Έλα εδώ, Τάισμα, Ύπνος, Ξύπνα, Παιχνίδι, μέγεθος,
  κυνήγι on/off, εκκίνηση με τα Windows, έξοδος.

## Sprites

`tools/extract_frames.py` κόβει τα frames από το `assets/spritesheet.png`:
βγάζει το φόντο, καθαρίζει τις άκρες και ευθυγραμμίζει κάθε frame με το
προηγούμενο ώστε να μην «τρέμει» η γάτα. Γράφει το `app/sprites.js`.

```bash
npm run sprites
```

## Τρέξιμο / build

Tauri (θέλει Rust και Visual Studio Build Tools με C++):

```bash
npm install
npm run tauri:dev   # τρέχει την εφαρμογή
npm run portable    # dist/Paidi-x.y.z-portable.exe: ένα αρχείο, χωρίς εγκατάσταση
```

Το portable exe θέλει μόνο το WebView2, που υπάρχει ήδη στα Windows 10/11. Οι
ρυθμίσεις μπαίνουν στο `%APPDATA%\dev.koufos.paidi\settings.json`. Με
`Paidi.exe --feed` (ή `--sleep`, `--wake`, `--play`, `--come`) στέλνεις εντολή
στη γάτα που ήδη τρέχει.

Electron:

```bash
npm install
npm start        # τρέχει την εφαρμογή (σε Windows)
npm run dist     # dist/Paidi-x.y.z-portable.exe και Paidi-x.y.z-setup.exe (σε Windows)
```

Το portable `.exe` (Tauri) χτίζεται αυτόματα από το GitHub Actions σε Windows
runner σε κάθε push (`.github/workflows/build-windows.yml`): Actions → τελευταίο
run → Artifacts → `Paidi-windows`. Το Electron δεν χτίζεται πια στο CI.

**Έκδοση.** Το version είναι αυτό του `package.json`, που το διαβάζει και το
`tauri.conf.json`. Για release: αλλάζεις το version στο `package.json`, κάνεις
commit, και σπρώχνεις tag `vX.Y.Z` με τον ίδιο αριθμό. Το CI βγάζει GitHub
release με το exe, και αποτυγχάνει αν το tag δεν ταιριάζει με το `package.json`.

Τα Windows SmartScreen θα πουν «άγνωστος εκδότης» γιατί το exe δεν είναι
υπογεγραμμένο: «Περισσότερες πληροφορίες» → «Εκτέλεση».

## Web demo

Το ίδιο `cat.js` τρέχει και σε browser με ψεύτικη επιφάνεια εργασίας
(`web/Dockerfile`, nginx). Ανοίγεις απλά το `app/index.html`.
