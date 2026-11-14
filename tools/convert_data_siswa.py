"""
Konversi daftar siswa berformat "blok per kelas" (seperti file Data Siswa Ujian.xlsx)
menjadi CSV siap impor ke sheet DATA_SISWA: ID_SISWA, NO_ABSEN, KELAS, NAMA.

Hanya kolom "NO" dan "NAMA PESERTA DIDIK" yang dibaca. Kolom lain pada file sumber
diabaikan dan TIDAK PERNAH ditulis ke file hasil.

Pemakaian:
    python tools/convert_data_siswa.py "<file sumber .xlsx>" "<file hasil .csv>" [--renumber]

--renumber : menomori ulang nomor absen secara berurutan (1..n) per kelas setelah diurutkan.
             Gunakan bila nomor absen di file sumber melompat/bolong.

Butuh: pip install openpyxl
"""
import csv
import re
import sys

try:
    import openpyxl
except ImportError:  # pragma: no cover
    sys.exit("Modul openpyxl belum terpasang. Jalankan: pip install openpyxl")

KELAS_RE = re.compile(r"KELAS\s*:\s*VIII\s*\.?\s*(\d+)", re.I)


def clean_name(value):
    text = str(value)
    # Buang emoji/simbol penanda (mis. bintang, silang), pertahankan huruf, angka, titik, koma, apostrof, tanda hubung.
    text = re.sub(r"[^A-Za-zÀ-ɏ0-9 .,'\-]", " ", text)
    return re.sub(r"\s+", " ", text).strip().upper()


def find_blocks(ws):
    blocks = []
    for row in ws.iter_rows():
        for cell in row:
            if isinstance(cell.value, str):
                m = KELAS_RE.search(cell.value)
                if m:
                    blocks.append(("VIII." + str(int(m.group(1))), cell.row, cell.column))
    return blocks


def read_block(ws, kelas, row, col):
    header_row = no_col = None
    for r in range(row, row + 6):
        for c in range(max(1, col - 1), col + 3):
            v = ws.cell(r, c).value
            if isinstance(v, str) and v.strip().upper() == "NO":
                header_row, no_col = r, c
                break
        if header_row:
            break
    if not header_row:
        raise ValueError(f"Header 'NO' untuk {kelas} tidak ditemukan")
    name_col = no_col + 1
    name_header = str(ws.cell(header_row, name_col).value or "").upper()
    if "NAMA" not in name_header:
        raise ValueError(f"Kolom NAMA untuk {kelas} tidak ditemukan")

    students, empty_streak, r = [], 0, header_row + 1
    while empty_streak < 3 and r <= ws.max_row + 1:
        no_val = ws.cell(r, no_col).value
        name_val = ws.cell(r, name_col).value
        # Berhenti bila bertemu header blok kelas lain yang berada pada kolom yang sama.
        if any(isinstance(v, str) and (KELAS_RE.search(v) or v.strip().upper().startswith("MAPEL"))
               for v in (no_val, name_val)):
            break
        if isinstance(no_val, str) and no_val.strip().upper() in ("NO", ""):
            no_val = None
        if no_val is None and (name_val is None or str(name_val).strip() == ""):
            empty_streak += 1
        else:
            empty_streak = 0
            if name_val is not None and str(name_val).strip():
                raw = str(name_val)
                students.append({
                    "no": int(float(no_val)) if no_val is not None else None,
                    "nama": clean_name(raw),
                    "raw": raw.strip(),
                    "order": len(students),
                })
        r += 1
    return students


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    renumber = "--renumber" in sys.argv
    if len(args) != 2:
        sys.exit(__doc__)
    src, dst = args

    wb = openpyxl.load_workbook(src, data_only=True)
    ws = wb.active
    blocks = find_blocks(ws)
    if not blocks:
        sys.exit("Tidak ada blok 'KELAS : VIII.x' yang ditemukan.")

    rows, report = [], []
    for kelas, r, c in blocks:
        students = read_block(ws, kelas, r, c)
        students.sort(key=lambda s: ((s["no"] if s["no"] is not None else 10_000), s["order"]))
        original = [s["no"] for s in students]
        if renumber:
            for i, s in enumerate(students, start=1):
                s["no"] = i
        nums = [s["no"] for s in students]
        dupes = sorted({n for n in nums if nums.count(n) > 1})
        changed = renumber and original != nums
        report.append((kelas, len(students), dupes, changed))
        code = kelas.replace(".", "")
        for s in students:
            if s["nama"] != s["raw"].upper():
                print(f"  [nama dibersihkan] {kelas} #{s['no']}: {s['raw']!r} -> {s['nama']!r}")
            rows.append([f"{code}-{s['no']:03d}", s["no"], kelas, s["nama"]])

    def kelas_key(k):
        return int(k.split(".")[1])

    rows.sort(key=lambda x: (kelas_key(x[2]), x[1]))
    ids = [x[0] for x in rows]
    dup_ids = sorted({i for i in ids if ids.count(i) > 1})

    with open(dst, "w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.writer(fh)
        writer.writerow(["ID_SISWA", "NO_ABSEN", "KELAS", "NAMA"])
        writer.writerows(rows)

    print("\nRingkasan:")
    for kelas, count, dupes, changed in sorted(report, key=lambda x: kelas_key(x[0])):
        note = []
        if dupes:
            note.append(f"NO_ABSEN ganda: {dupes}")
        if changed:
            note.append("nomor absen dinomori ulang")
        print(f"  {kelas:<8} {count:>3} siswa  {'; '.join(note)}")
    print(f"  TOTAL    {len(rows):>3} siswa")
    if dup_ids:
        print(f"\nPERINGATAN: ID_SISWA ganda {dup_ids}")
    names = {}
    for r in rows:
        names.setdefault(r[3], []).append(r[2])
    same = {n: k for n, k in names.items() if len(k) > 1}
    if same:
        print("\nNama sama (dibedakan oleh kelas/no. absen):", same)
    print(f"\nFile hasil: {dst}")


if __name__ == "__main__":
    main()
