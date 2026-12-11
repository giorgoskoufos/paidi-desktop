# Paidi 🐾

Μια μικρή γάτα που ζει στην επιφάνεια εργασίας των Windows. Περπατάει, τρέχει,
πηδάει, τεντώνεται, παίζει, κοιμάται πάνω στη γραμμή εργασιών και κυνηγάει το
ποντίκι. Κλικ πάνω της = αντιδρά, ποντίκι ακίνητο πάνω της = χάδι, σύρσιμο = τη
σηκώνεις και την πετάς.

## Πώς δουλεύει

- **Electron**: ένα διάφανο, χωρίς πλαίσιο, always-on-top παράθυρο σε όλη την
  κύρια οθόνη (`app/main.js`). Δεν παίρνει ποτέ focus, δεν φαίνεται στη γραμμή
  εργασιών, και τα κλικ περνάνε από μέσα του (`setIgnoreMouseEvents`). Μόνο όταν
  ο κέρσορας είναι πάνω στα pixel της γάτας το παράθυρο δέχεται το ποντίκι.
- Το «πάτωμα» είναι η πάνω άκρη της γραμμής εργασιών (`workArea`).
- Η συμπεριφορά (`app/cat.js`) είναι μια state machine: idle, sit, walk, run,
  hop/jump, play, stretch, drowsy → sleep → wake, chase (κυνήγι ποντικιού με
  πήδημα), pet, held, fall. Η «ενέργεια» πέφτει με τον χρόνο και η γάτα κοιμάται.
- Εικονίδιο στο system tray: Έλα εδώ, Ύπνος, Ξύπνα, Παιχνίδι, μέγεθος,
  κυνήγι on/off, εκκίνηση με τα Windows, έξοδος.

## Sprites

`tools/extract_frames.py` κόβει τα frames από το `assets/spritesheet.png`:
βγάζει το φόντο, καθαρίζει τις άκρες και ευθυγραμμίζει κάθε frame με το
προηγούμενο ώστε να μην «τρέμει» η γάτα. Γράφει το `app/sprites.js`.

```bash
npm run sprites
```

## Τρέξιμο / build

```bash
npm install
npm start        # τρέχει την εφαρμογή (σε Windows)
npm run dist     # dist/Paidi-x.y.z-portable.exe και Paidi-x.y.z-setup.exe (σε Windows)
```

Το `.exe` χτίζεται αυτόματα από το GitHub Actions σε Windows runner σε κάθε push
(`.github/workflows/build-windows.yml`): Actions → τελευταίο run → Artifacts →
`Paidi-windows`.

- `Paidi-…-portable.exe`: ένα αρχείο, διπλό κλικ και τρέχει.
- `Paidi-…-setup.exe`: εγκατάσταση με συντόμευση.

Τα Windows SmartScreen θα πουν «άγνωστος εκδότης» γιατί το exe δεν είναι
υπογεγραμμένο: «Περισσότερες πληροφορίες» → «Εκτέλεση».

## Web demo

Το ίδιο `cat.js` τρέχει και σε browser με ψεύτικη επιφάνεια εργασίας
(`web/Dockerfile`, nginx). Ανοίγεις απλά το `app/index.html`.
