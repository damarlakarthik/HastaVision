import os, shutil

SRC = os.environ["MUDRA_SOURCE"]
DST = os.environ["MUDRA_DESTINATION"]

# Actual folder names from your dataset -> clean class name to use going forward
ASAMYUTA_MAP = {
    "Alapadmam(1)": "Alapadma",
    "Aralam(1)": "Arala",
    "Ardhachandran(1)": "Ardhachandra",
    "Ardhapathaka(1)": "Ardhapataka",
    "Bramaram(1)": "Bhramara",
    "Chandrakala(1)": "Chandrakala",
    "Chaturam(1)": "Chatura",
    "Hamsapaksha(1)": "Hamsapakshika",
    "Hamsasyam(1)": "Hamsasya",
    "Kangulam(1)": "Kangula",
    "Kapith(1)": "Kapitha",
    "Katrimukha(1)": "Kartarimukha",
    "Mayura(1)": "Mayura",
    "Mrigasirsha(1)": "Mrigashirsha",
    "Mukulam(1)": "Mukula",
    "Mushti(1)": "Mushti",
    "Padmakosha(1)": "Padmakosha",
    "Pathaka(1)": "Pataka",
    "Sarpasirsha(1)": "Sarpashirsha",
    "Shukatundam(1)": "Shukatunda",
    "Sikharam(1)": "Shikhara",
    "Simhamukham(1)": "Simhamukha",
    "Suchi(1)": "Suchi",
    "Tamarachudam(1)": "Tamrachuda",
    "Tripathaka(1)": "Tripataka",
    "Trishulam(1)": "Trishula",
    # Katakamukha has 3 sub-variant folders -> merge into one class folder
    "Katakamukha_1": "Katakamukha",
    "Katakamukha_2": "Katakamukha",
    "Katakamukha_3": "Katakamukha",
}
# Note: "Sandamsha" is NOT present in this dataset at all — confirmed missing (27/28 found)

os.makedirs(DST, exist_ok=True)
found_classes = set()

for folder, clean_name in ASAMYUTA_MAP.items():
    src_path = os.path.join(SRC, folder)
    dst_path = os.path.join(DST, clean_name)
    if os.path.isdir(src_path):
        os.makedirs(dst_path, exist_ok=True)
        for f in os.listdir(src_path):
            shutil.copy2(os.path.join(src_path, f), dst_path)
        found_classes.add(clean_name)
    else:
        print(f"WARNING: folder not found -> {folder}")

print(f"\nDone. {len(found_classes)}/28 asamyuta classes copied to {DST}")
missing_from_standard28 = {"Sandamsha"}  # known gap
print("Still missing:", missing_from_standard28)