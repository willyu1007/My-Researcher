#!/usr/bin/env python3
"""Freeze Paper 1 immutable dataset inputs:
  1) data/vocab/clef2017_audited_vocab.json  (24 eligible multi-concept CLEF 2017 reviews + full 50-review audit)
  2) data/corpus/clef2017_shared_abstracts.json (real PubMed abstracts via official NCBI Entrez efetch)

Zero commercial APIs, zero target LLM calls, deterministic seed=20261204.
"""
from __future__ import annotations

import hashlib
import json
import random
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

WORKLOAD_ROOT = Path(__file__).resolve().parent
DATA_CORPUS_DIR = WORKLOAD_ROOT / "data" / "corpus"
DATA_VOCAB_DIR = WORKLOAD_ROOT / "data" / "vocab"

CLEF_REPO = Path("/Users/yurui/Desktop/phd-compositional-evidence/验证/v2_clef_tar_soft_qual/clef_tar_repo/2017-TAR")
EXISTING_CACHE = Path("/Users/yurui/Desktop/phd-compositional-evidence/验证/v2_clef_tar_soft_qual/clef_dev_abstracts.json")

SEED = 20261204

# Pre-frozen audited multi-concept vocabulary across all 24 eligible non-duplicate CLEF 2017 TAR reviews.
# Every concept regex is grounded in the official CLEF 2017 PubMed search strategy with synonym/abbreviation
# collapsing and boundary exclusions to avoid cross-modality collisions.
AUDITED_TOPICS = [
    # --- Low fan-out (k = 3..5) ---
    {
        "topic_id": "CD009591",
        "split": "train",
        "domain": "endometriosis_imaging",
        "concepts": [
            ["magnetic resonance imaging", r"\b(?:magnetic\s+resonance|mri)\b"],
            ["non-endoscopic ultrasonography", r"(?<!endoscopic\s)(?<!endorectal\s)\b(?:ultraso\w*|sonograph\w*|echograph\w*)\b"],
            ["radiography", r"\b(?:radiograph\w*|x[- ]ray)\b"],
        ],
    },
    {
        "topic_id": "CD008803",
        "split": "test",
        "domain": "glaucoma_onh_imaging",
        "concepts": [
            ["confocal scanning laser ophthalmoscopy HRT", r"\b(?:heidelberg\s+retina\w*\s+tomograph\w*|confocal\s+scan\w*\s+laser\s+ophthalm\w*|\bhrt\b(?!\s*(?:users?|therapy|hormone|replacement|estrogen|oestrogen|women|postmenopausal)))"],
            ["scanning laser polarimetry GDx", r"\b(?:scan\w*\s+laser\s+polarimetr\w*|\bgdx\b|\bslp\b|variable\s+corneal\s+compensat\w*|enhanced\s+corneal\s+compensat\w*)\b"],
            ["optical coherence tomography OCT", r"\b(?:optical\s+coherence\s+tomograph\w*|\boct\b)\b"],
        ],
    },
    {
        "topic_id": "CD009185",
        "split": "test",
        "domain": "pyelonephritis_biomarkers",
        "concepts": [
            ["procalcitonin PCT", r"\b(?:procalcitonin|\bpct\b(?!\s*(?:of|in\s+the|change|increase|decrease)))\b"],
            ["C-reactive protein CRP", r"\b(?:c[- ]reactive\s+protein|\bcrp\b)\b"],
            ["erythrocyte sedimentation rate ESR", r"\b(?:erythrocyte\s+sedimentation\s+rate|blood\s+sedimentation|\besr\b)\b"],
        ],
    },
    {
        "topic_id": "CD010023",
        "split": "test",
        "domain": "scaphoid_imaging",
        "concepts": [
            ["magnetic resonance imaging MRI", r"\b(?:magnetic\s+resonance\s+(?:imag\w*|tomograph\w*|scan\w*)|mri|mris|nmri)\b"],
            ["X-ray computed tomography CT", r"(?<!emission\s)(?<!positron\s)(?<!pet/)(?<!spect/)\b(?:computed\s+tomograph\w*|computeri[sz]ed\s+tomograph\w*|ct\s+scan\w*|\bct\b)\b"],
            ["bone scintigraphy radionuclide scan", r"\b(?:scintigraph\w*|radioscintigraph\w*|scintiscan\w*|bone\s+scan\w*|radionuclide\s+imag\w*)\b"],
        ],
    },
    {
        "topic_id": "CD009372",
        "split": "test",
        "domain": "intracranial_angiography",
        "concepts": [
            ["magnetic resonance angiography MRA", r"\b(?:magnetic\s+resonance\s+angiogra\w*|mr\s+angiogra\w*|\bmra\b)\b"],
            ["computed tomography angiography CTA", r"\b(?:computed\s+tomograph\w*\s+angiogra\w*|ct\s+angiogra\w*|\bcta\b)\b"],
            ["digital subtraction catheter angiography DSA", r"\b(?:digital\s+subtraction\s+angiogra\w*|catheter\s+angiogra\w*|cerebral\s+angiogra\w*|\bdsa\b|\biadsa\b)\b"],
        ],
    },
    {
        "topic_id": "CD009519",
        "split": "test",
        "domain": "nsclc_nuclear_imaging",
        "concepts": [
            ["FDG positron emission tomography PET", r"\b(?:positron[- ]emission\s+tomograph\w*|fluorodeoxyglucose|fludeoxyglucose|\bfdg\b|\bpet\b)\b"],
            ["single-photon emission tomography SPECT", r"\b(?:single[- ]photon\s+emission\s+(?:computed\s+)?tomograph\w*|\bspect\b|\bspet\b)\b"],
            ["spiral or helical computed tomography", r"\b(?:spiral\s+(?:computed\s+tomograph\w*|ct)|helical\s+(?:computed\s+tomograph\w*|ct)|mediastinoscop\w*)\b"],
        ],
    },
    {
        "topic_id": "CD009020",
        "split": "train",
        "domain": "rotator_cuff_anatomy",
        "concepts": [
            ["subscapularis", r"\bsubscapularis\b"],
            ["supraspinatus", r"\bsupraspinatus\b"],
            ["infraspinatus", r"\binfraspinatus\b"],
            ["teres minor", r"\bteres\s+minor\b"],
        ],
    },
    {
        "topic_id": "CD010632",
        "split": "train",
        "domain": "alzheimer_fdg_metabolism",
        "concepts": [
            ["glucose metabolism", r"\bglucose\s+metabol\w*\b"],
            ["hypometabolism", r"\bhypometabol\w*\b"],
            ["cerebral metabolic rate", r"\b(?:cerebral\s+metabolic\s+rate|cmrgl\w*|rcmrglu)\b"],
            ["hypoperfusion", r"\bhypoperfus\w*\b"],
        ],
    },
    {
        "topic_id": "CD008782",
        "split": "test",
        "domain": "alzheimer_amyloid_markers",
        "concepts": [
            ["neurofibrillary tangles", r"\bneurofibril\w*\b"],
            ["neurofilament proteins", r"\bneurofilament\w*\b"],
            ["amyloid senile plaques", r"\b(?:senile|amyloid|neuritic)\s+plaque\w*\b"],
            ["amyloid beta peptide", r"\b(?:amyloid[- ]*(?:beta|β)|(?:beta|β)[- ]?amyloid|a(?:beta|β)\w*|a\s*(?:beta|β)|(?:beta|β)\s*a4|abpp)\b"],
        ],
    },
    {
        "topic_id": "CD008054",
        "split": "train",
        "domain": "cervical_triage_lesions",
        "concepts": [
            ["atypical squamous cells ASCUS", r"\b(?:ascus|asc[- ]us|atypical\s+squamous\s+cells?)\b"],
            ["low-grade squamous intraepithelial lesion LSIL", r"\b(?:lsil|low[- ]grade\s+squamous\s+intraepithelial)\b"],
            ["high-grade squamous intraepithelial lesion HSIL", r"\b(?:hsil|high[- ]grade\s+squamous\s+intraepithelial)\b"],
            ["cervical intraepithelial neoplasia CIN", r"\b(?:cervical\s+intraepithelial\s+neoplasia|\bcin\s*[123]?\b|\bcin[123]\b)\b"],
        ],
    },
    {
        "topic_id": "CD009551",
        "split": "test",
        "domain": "aspergillosis_species",
        "concepts": [
            ["Aspergillus fumigatus", r"\b(?:a\.|aspergillus)\s*fumigatus\b"],
            ["Aspergillus flavus", r"\b(?:a\.|aspergillus)\s*flavus\b"],
            ["Aspergillus niger", r"\b(?:a\.|aspergillus)\s*niger\b"],
            ["Aspergillus terreus", r"\b(?:a\.|aspergillus)\s*terreus\b"],
            ["Aspergillus clavatus", r"\b(?:a\.|aspergillus)\s*clavatus\b"],
        ],
    },
    # --- Medium & High fan-out (k = 6..14) ---
    {
        "topic_id": "CD009135",
        "split": "test",
        "domain": "visceral_leishmaniasis_tests",
        "concepts": [
            ["rK39 recombinant antigen test", r"\b(?:rk39|k39)\b"],
            ["direct agglutination test DAT", r"\b(?:direct\s+agglutination\s+test|\bdat\b(?!\s*(?:scan|binding|imaging|spect|dopamine)))"],
            ["latex agglutination KAtex", r"\b(?:latex\s+(?:agglutination|fixation)|katex)\b"],
            ["ELISA enzyme-linked immunosorbent assay", r"\b(?:elisa|enzyme[- ]linked\s+immunosorbent)\b"],
            ["dipstick strip or lateral flow assay", r"\b(?:dipstick\w*|lateral\s+flow|strip\s+test\w*|immunochromatograph\w*)\b"],
            ["immunoblotting western blot", r"\b(?:immunoblot\w*|western\s+blot\w*)\b"],
        ],
    },
    {
        "topic_id": "CD010633",
        "split": "test",
        "domain": "lewy_body_dat_tracers",
        "concepts": [
            ["FP-CIT DaTSCAN ioflupane", r"\b(?:fp[- ]?cit|datscan|ioflupane)\b"],
            ["beta-CIT tracer", r"\b(?:beta[- ]?cit|β[- ]?cit)\b"],
            ["TRODAT-1 tracer", r"\btrodat[- ]?1?\b"],
            ["PE2I or altropane tracer", r"\b(?:pe2i|altropane)\b"],
            ["dopamine transporter SPECT", r"\b(?:dopamine\s+transporter|\bdat\s+spect\b|\bdat\s+scan\w*)\b"],
            ["striatal dopaminergic uptake", r"\b(?:striatal\s+(?:uptake|binding|dopamin\w*)|nigrostriatal)\b"],
        ],
    },
    {
        "topic_id": "CD009579",
        "split": "test",
        "domain": "schistosomiasis_assays",
        "concepts": [
            ["proteinuria", r"\bproteinuria\b"],
            ["albuminuria", r"\balbuminuria\b"],
            ["circulating cathodic antigen CCA", r"\b(?:circulating\s+cathodic\s+antigen|(?:urine|urinary|schistosom\w*|reagent|point[- ]of[- ]care).{0,40}\bcca\b|\bcca\b.{0,40}(?:assay|test|strip|urine|schistosom\w*|antigen))"],
            ["circulating anodic antigen CAA", r"\b(?:circulating\s+anodic\s+antigen|(?:urine|serum|schistosom\w*|antigen).{0,40}\bcaa\b|\bcaa\b.{0,40}(?:assay|test|urine|schistosom\w*|antigen))"],
            ["urinalysis", r"\burinalys\w*\b"],
            ["ELISA enzyme immunoassay", r"\b(?:elisa|eia|enzyme[- ]linked\s+immunosorbent)\b"],
            ["urine reagent dipstick strip", r"\b(?:dipstick\w*|reagent\s+strip\w*|test\s+strip\w*|haemastix)\b"],
        ],
    },
    {
        "topic_id": "CD011548",
        "split": "train",
        "domain": "cbd_stones_modalities",
        "concepts": [
            ["computed tomography CT", r"(?<!emission\s)(?<!pet/)(?<!spect/)\b(?:computed\s+tomograph\w*|computeri[sz]ed\s+tomograph\w*|ct\s+scan\w*|ct)\b"],
            ["magnetic resonance imaging MRI", r"\b(?:magnetic\s+resonance\s+imag\w*|mri|nmri)\b"],
            ["non-endoscopic ultrasound", r"(?<!endoscopic\s)(?<!endorectal\s)\b(?:ultraso\w*|sonograph\w*|echograph\w*)\b"],
            ["endoscopic ultrasound EUS", r"\b(?:endosonograph\w*|endoscopic\s+ultraso\w*|endorectal\s+ultraso\w*|eus)\b"],
            ["endoscopic retrograde cholangiopancreatography ERCP", r"\b(?:ercp|endoscopic\s+retrograde\s+cholangio\w*)\b"],
            ["magnetic resonance cholangiopancreatography MRCP", r"\b(?:mrcp|magnetic\s+resonance\s+cholangio\w*)\b"],
            ["liver function tests", r"\bliver\s+function\s+test\w*\b"],
        ],
    },
    {
        "topic_id": "CD010409",
        "split": "train",
        "domain": "vulval_sentinel_node",
        "concepts": [
            ["technetium-99m radiocolloid", r"\b(?:technetium|tc[- ]?99m|99mtc|radiocolloid\w*)\b"],
            ["blue dye vital mapping", r"\b(?:blue\s+dye|patent\s+blue|methylene\s+blue|isosulfan|lymphazurin)\b"],
            ["lymphoscintigraphy gamma probe", r"\b(?:lymphoscintigraph\w*|lymphoscintigram\w*|gamma\s+(?:camera|probe|counter))\b"],
            ["fluorescence imaging", r"\b(?:fluorescen\w*|indocyanine\s+green)\b"],
            ["frozen section histology", r"\bfrozen\s+section\w*\b"],
            ["ultrastaging serial microsectioning", r"\b(?:ultrastaging|ultra[- ]staging|microsection\w*|serial\s+section\w*)\b"],
            ["immunohistochemistry cytokeratin", r"\b(?:immunohistochem\w*|cytokeratin\w*)\b"],
        ],
    },
    {
        "topic_id": "CD010276",
        "split": "test",
        "domain": "oral_cancer_diagnostics",
        "concepts": [
            ["oral brush biopsy exfoliative cytology", r"\b(?:brush\s+biops\w*|oralcdx|oral\s+cdx|exfoliative\s+cytolog\w*|liquid[- ]based\s+cytolog\w*)\b"],
            ["toluidine blue vital staining", r"\b(?:toluidine\s+blue|tolonium\s+chloride|tolu?dine\s+(?:dye|stain|rinse))\b"],
            ["autofluorescence chemiluminescence light visualization", r"\b(?:autofluorescen\w*|chemiluminescen\w*|velscope|vizilite|fluorescence\s+(?:visuali[sz]ation|spectroscop\w*))\b"],
            ["optical coherence tomography", r"\b(?:optical\s+coherence\s+tomograph\w*|\boct\b)\b"],
            ["oral leukoplakia", r"\bleukoplakia\b"],
            ["erythroplakia", r"\berythroplak\w*\b"],
            ["oral lichen planus", r"\blichen\s+planus\b"],
        ],
    },
    {
        "topic_id": "CD009647",
        "split": "test",
        "domain": "dehydration_signs_labs",
        "concepts": [
            ["hypernatremia or hyponatremia", r"\b(?:hypernatr\w*|hyponatr\w*)\b"],
            ["hyperkalemia or hypokalemia", r"\b(?:hyperkal\w*|hypokal\w*)\b"],
            ["plasma or serum osmolality tonicity", r"\b(?:osmolalit\w*|osmolarit\w*|plasma\s+tonicit\w*)\b"],
            ["hypovolemia or hemoconcentration", r"\b(?:hypovola?emi\w*|ha?emoconcentrat\w*)\b"],
            ["skin turgor dry tongue or mucosa", r"\b(?:skin\s+turgor|dry\s+(?:tongue|mouth|mucous|mucosa|axilla)|furrowed\s+tongue)\b"],
            ["sunken or dry eyes", r"\b(?:sunken\s+eyes?|dry\s+eyes?)\b"],
            ["urine specific gravity or dark color", r"\b(?:urine\s+(?:specific\s+gravity|osmolalit\w*|colo?ur|concentration)|dark\s+urine)\b"],
            ["orthostatic postural hypotension or tachycardia", r"\b(?:orthosta\w*|postural\s+(?:hypotension|blood\s+pressure|pulse|dizz\w*))\b"],
        ],
    },
    {
        "topic_id": "CD010653",
        "split": "test",
        "domain": "schizophrenia_criteria",
        "concepts": [
            ["ICD classification", r"\bicd[- ]?(?:9|10|8|11)?\b"],
            ["DSM diagnostic manual", r"\bdsm[- ]?(?:iii|iv|v|ii|3|4|5)?\b"],
            ["Research Diagnostic Criteria RDC", r"\b(?:research\s+diagnostic\s+criteria|\brdc\b)\b"],
            ["Feighner criteria", r"\bfeighner\b"],
            ["Schneider first-rank symptoms", r"\b(?:schneider\w*|first[- ]rank\s+symptom\w*)\b"],
            ["Bleuler or Kraepelin criteria", r"\b(?:bleuler\w*|kraepelin\w*)\b"],
            ["Present State Examination PSE", r"\b(?:present\s+state\s+examination|\bpse\b)\b"],
            ["operational diagnostic criteria", r"\b(?:operational\s+criteri\w*|ipss|new\s+haven\s+schizophrenia)\b"],
        ],
    },
    {
        "topic_id": "CD007431",
        "split": "test",
        "domain": "lumbar_radiculopathy_exam",
        "concepts": [
            ["straight leg raising Lasegue test", r"\b(?:straight[- ]leg\s+rais\w*|las[eè]gue(?:'s)?|\bslr\b)\b"],
            ["femoral nerve stretch test", r"\bfemoral\s+(?:nerve\s+)?stretch\b"],
            ["slump test", r"\bslump\s+(?:test|sign|maneuver|manoeuvre)\b"],
            ["Bragard Naffziger bell or hyperextension sign", r"\b(?:bragard\w*|naffziger\w*|bell\s+test|hyperextension\s+test)\b"],
            ["Achilles or ankle tendon reflex", r"\b(?:achilles\s+(?:tendon\s+)?(?:reflex|areflexia)|ankle\s+(?:jerk|reflex))\b"],
            ["knee or patellar reflex", r"\b(?:knee\s+(?:jerk|reflex)|patellar\s+reflex)\b"],
            ["dermatomal sensory deficit testing", r"\b(?:dermatom\w*\s+(?:sensor\w*|sensibilit\w*|hypoesthes\w*|numbness|loss)|sensory\s+(?:deficit|loss|testing))\b"],
            ["foot dorsiflexion or leg muscle weakness", r"\b(?:dorsiflexion\s+weakness|muscle\s+(?:weakness|strength|power)\s+(?:test\w*|of\s+the\s+leg|in\s+the\s+leg)|paresis)\b"],
            ["calf wasting or muscle atrophy", r"\b(?:calf\s+(?:wasting|atrophy)|muscle\s+(?:wasting|atrophy))\b"],
        ],
    },
    {
        "topic_id": "CD011984",
        "split": "train",
        "domain": "downs_syndrome_screening",
        "concepts": [
            ["nuchal translucency", r"\bnuchal\s+translucenc\w*\b"],
            ["PAPP-A plasma protein", r"\b(?:papp[- ]?a|pregnancy[- ]associated\s+plasma\s+protein)\b"],
            ["beta-hCG chorionic gonadotropin", r"\b(?:b[- ]?hcg|beta[- ]?hcg|chorionic\s+gonadotrop(?:h)?in)\b"],
            ["alpha-fetoprotein AFP", r"\b(?:alpha[- ]?fetoprotein\w*|afp)\b"],
            ["unconjugated estriol uE3", r"\b(?:unconjugated\s+o?estriol|ue3)\b"],
            ["inhibin A", r"\binhibin\b"],
            ["ultrasound", r"(?<!endoscopic\s)(?<!endorectal\s)\b(?:ultraso\w*|sonograph\w*)\b"],
            ["amniocentesis", r"\bamniocentesis\b"],
            ["chorionic villus sampling CVS", r"\b(?:chorion\w*\s+vill\w*\s+sampling|(?<!inter-assay\s)(?<!intra-assay\s)(?<!assay\s)\bcvs\b(?!\s*(?:were|was|of\s+\d|<|>|%)))"],
            ["nasal bone", r"\bnasal\s+bone\b"],
        ],
    },
    {
        "topic_id": "CD007427",
        "split": "train",
        "domain": "shoulder_impingement_tests",
        "concepts": [
            ["Neer impingement test", r"\b(?:neer(?:'s|-type)?(?:\s+(?:subacromial\s+)?impingement)?\s+(?:tests?|signs?|maneuvers?|manoeuvres?)|(?:hawkins|crank|jobe|gerber|speed|yergason)[^.;]{0,40}\bneer\b[^.;]{0,40}\btests?\b|\bneer\b[^.;]{0,30}\bhawkins[^.;]{0,30}\btests?\b|impingement\s+test\s+according\s+to\s+neer)\b"],
            ["Hawkins-Kennedy test", r"\bhawkins?(?:'s|')?(?:[- ]kennedy)?\b"],
            ["Jobe empty-can test", r"\b(?:empty[- ]can|jobe(?:'s\b|'(?!\w)|\b)(?!\s+relocation))\b"],
            ["full can test", r"\bfull[- ]can\b"],
            ["Gerber lift-off test", r"\b(?:lift[- ]off|gerber(?:'s|')?)\b"],
            ["O'Brien active compression test", r"\b(?:o'?brien(?:'s|')?|active\s+compression)\b"],
            ["Speed biceps test", r"\b(?:speed(?:'s|')?\s+(?:tests?|signs?|maneuvers?|manoeuvres?)|(?:neer|hawkins|jobe|gerber|o'?brien|yergason|crank)[^.;]{0,50}\bspeed\b[^.;]{0,40}\btests?\b|\bspeed,\s+yergason)\b"],
            ["Yergason test", r"\byergason(?:'s|')?\b"],
            ["Crank labral test", r"\b(?:crank\s+(?:tests?|signs?|result)|(?:active\s+compression|anterior\s+slide|pain\s+provocation)[^.;]{0,40}\bcrank\b|\bcrank,\s+(?:anterior\s+slide|jobe))"],
            ["painful arc sign", r"\bpainful\s+arc\b"],
        ],
    },
    {
        "topic_id": "CD008691",
        "split": "train",
        "domain": "cardiac_cad_testing",
        "concepts": [
            ["echocardiography", r"\bechocardiogr\w*\b"],
            ["dipyridamole stress", r"\b(?:dipyridamole|persantin)\b"],
            ["dobutamine stress", r"\bdobutamine\b"],
            ["adenosine stress", r"\badenosine\b"],
            ["SPECT emission tomography", r"\b(?:spect|single[- ]photon\s+emission(?:\s+computed\s+tomograph\w*)?)\b"],
            ["thallium scintigraphy", r"\bthallium\b"],
            ["technetium sestamibi", r"\b(?:technetium|sestamibi|cardiolite)\b"],
            ["X-ray computed tomography CT EBT", r"(?<!emission\s)(?<!positron\s)(?<!pet/)(?<!spect/)\b(?:computed\s+tomograph\w*|electron\s+beam\s+tomograph\w*|ct\s+scan\w*|ebct|ebt|mdct|msct)\b"],
            ["magnetic resonance imaging MRA", r"\b(?:magnetic\s+resonance|mri|mra)\b"],
            ["coronary angiography catheterization", r"\b(?:angiogr\w*|coronary\s+catheteri[sz]ation)\b"],
            ["troponin biomarker", r"\btroponin\w*\b"],
            ["coronary calcium score", r"\bcalcium\s+scor\w*\b"],
        ],
    },
    {
        "topic_id": "CD012019",
        "split": "test",
        "domain": "endometriosis_biomarkers",
        "concepts": [
            ["vascular endothelial growth factor VEGF", r"\b(?:vascular\s+endothelial\s+growth\s+factor|\bvegf\b)\b"],
            ["fibroblast growth factor FGF", r"\b(?:fibroblast\s+growth\s+factor|\bfgf\b)\b"],
            ["epidermal growth factor EGF EGFR", r"\b(?:epidermal\s+growth\s+factor|\begf\b|\begfr\b)\b"],
            ["insulin-like growth factor IGF-I", r"\b(?:insulin[- ]like\s+growth\s+factor|\bigf[- ]?1\b|\bigf[- ]?i\b)\b"],
            ["transforming growth factor TGF", r"\b(?:transforming\s+growth\s+factor|\btgf[- ]?(?:alpha|beta|a|b|α|β)\b)\b"],
            ["leptin", r"\bleptin\w*\b"],
            ["matrix metalloproteinase MMP TIMP", r"\b(?:matrix\s+metalloproteinase\w*|\bmmp[- ]?\d*\b|\btimp[- ]?\d*\b)\b"],
            ["cancer antigen CA-125", r"\b(?:ca[- ]?125|cancer\s+antigen\s+125)\b"],
            ["cancer antigen CA-19-9", r"\b(?:ca[- ]?19[- ]?9|cancer\s+antigen\s+19[- ]?9)\b"],
            ["placental protein 14 glycodelin", r"\b(?:pp[- ]?14|placental\s+protein\s+14|glycodelin)\b"],
            ["follistatin or osteopontin", r"\b(?:follistatin|osteopontin)\b"],
            ["soluble adhesion molecules sICAM sVCAM", r"\b(?:sicam|svcam|soluble\s+(?:intercellular\s+adhesion|e[- ]?cadherin|e[- ]?selectin))\b"],
            ["interleukin or cytokine panel", r"\b(?:interleukin[- ]?\d+|\bil[- ]?(?:6|8|1|10)\b|cytokine\w*)\b"],
            ["anti-endometrial or antiphospholipid autoantibodies", r"\b(?:anti[- ]?endometrial|antiphospholipid|autoantibod\w*)\b"],
        ],
    },
]

EXCLUDED_50_AUDIT = [
    {"topic_id": "CD011549", "split": "train", "category": "duplicate_concept_set", "reason": "Shares identical bile-duct imaging modality clause with CD011548"},
    {"topic_id": "CD010339", "split": "test", "category": "duplicate_concept_set", "reason": "Shares identical bile-duct imaging modality clause with CD011548"},
    {"topic_id": "CD011975", "split": "train", "category": "duplicate_concept_set", "reason": "Shares Down syndrome serum marker clause with CD011984"},
    {"topic_id": "CD009925", "split": "test", "category": "duplicate_concept_set", "reason": "Shares Down syndrome serum marker clause with CD011984"},
    {"topic_id": "CD010173", "split": "test", "category": "duplicate_concept_set", "reason": "Shares identical oral cancer search clause with CD010276"},
    {"topic_id": "CD010772", "split": "test", "category": "duplicate_concept_set", "reason": "Duplicate IQCODE search clause of CD010771"},
    {"topic_id": "CD010783", "split": "test", "category": "duplicate_concept_set", "reason": "Duplicate MMSE search clause of CD011145"},
    {"topic_id": "CD010438", "split": "train", "category": "single_or_binary_concept", "reason": "Only 2 index devices (TEG vs ROTEM) after synonym collapse"},
    {"topic_id": "CD009593", "split": "train", "category": "single_or_binary_concept", "reason": "Single molecular assay (Xpert MTB/RIF)"},
    {"topic_id": "CD011134", "split": "train", "category": "single_or_binary_concept", "reason": "Single biomarker (blood CEA)"},
    {"topic_id": "CD010771", "split": "train", "category": "single_or_binary_concept", "reason": "Single screening questionnaire (IQCODE)"},
    {"topic_id": "CD007394", "split": "train", "category": "single_or_binary_concept", "reason": "Single antigen assay (galactomannan)"},
    {"topic_id": "CD009944", "split": "train", "category": "single_or_binary_concept", "reason": "Single modality (endoscopic ultrasonography)"},
    {"topic_id": "CD008760", "split": "test", "category": "single_or_binary_concept", "reason": "Single modality (capsule endoscopy)"},
    {"topic_id": "CD010775", "split": "test", "category": "single_or_binary_concept", "reason": "Single cognitive test (MoCA)"},
    {"topic_id": "CD008081", "split": "test", "category": "single_or_binary_concept", "reason": "Single modality (optical coherence tomography)"},
    {"topic_id": "CD010542", "split": "test", "category": "single_or_binary_concept", "reason": "Single modality (transient elastography / FibroScan)"},
    {"topic_id": "CD010896", "split": "test", "category": "single_or_binary_concept", "reason": "Single modality (rCBF SPECT)"},
    {"topic_id": "CD011145", "split": "test", "category": "single_or_binary_concept", "reason": "Single cognitive test (MMSE)"},
    {"topic_id": "CD010705", "split": "test", "category": "single_or_binary_concept", "reason": "Single line-probe assay (GenoType MTBDRsl)"},
    {"topic_id": "CD010386", "split": "test", "category": "single_or_binary_concept", "reason": "Single PET tracer (11C-PIB-PET)"},
    {"topic_id": "CD010860", "split": "test", "category": "single_or_binary_concept", "reason": "Single cognitive test (Mini-Cog)"},
    {"topic_id": "CD008686", "split": "train", "category": "generic_non_enumerable", "reason": "Broad non-specific low-back pain red-flag filter (history/clinical/sign)"},
    {"topic_id": "CD008643", "split": "train", "category": "generic_non_enumerable", "reason": "Broad non-specific low-back pain vertebral fracture red-flag filter"},
    {"topic_id": "CD009323", "split": "train", "category": "generic_non_enumerable", "reason": "Single laparoscopy intervention with broad organ/neoplasm synonyms"},
    {"topic_id": "CD009786", "split": "test", "category": "generic_non_enumerable", "reason": "Single laparoscopy intervention with broad ovarian neoplasm synonyms"},
]


def load_clef_topics_and_qrels() -> tuple[dict[str, dict], dict[str, dict[str, int]]]:
    topics: dict[str, dict] = {}
    for split, sub in [("train", "training/topics_train"), ("test", "testing/topics")]:
        for p in sorted((CLEF_REPO / sub).glob("*")):
            if not p.is_file():
                continue
            txt = p.read_text(errors="ignore")
            tid = title = ""
            for line in txt.splitlines()[:12]:
                if line.startswith("Topic:"):
                    tid = line.split(":", 1)[1].strip()
                elif line.startswith("Title:"):
                    title = line.split(":", 1)[1].strip()
            pids_part = txt.split("Pids:", 1)[1] if "Pids:" in txt else ""
            # Fixed 4-to-9 digit PMID regex (fixes the 4-digit PMID bug caught in V2 audit!)
            pids = list(dict.fromkeys(re.findall(r"\b\d{4,9}\b", pids_part)))
            if tid:
                topics[tid] = {"topic_id": tid, "split": split, "title": title, "pids": pids}

    qrels: dict[str, dict[str, int]] = {}
    qrel_files = [
        CLEF_REPO / "training/qrels/qrel_abs_train",
        CLEF_REPO / "testing/qrels/qrel_abs_test.txt",
    ]
    for qf in qrel_files:
        for line in qf.read_text(errors="ignore").splitlines():
            parts = line.strip().split()
            if len(parts) >= 4:
                tid, _, pid, rel = parts[0], parts[1], parts[2], int(parts[3])
                qrels.setdefault(tid, {})[pid] = rel
    return topics, qrels


def fetch_pubmed_batch(pmids: list[str]) -> dict[str, dict]:
    url = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"
    data = urllib.parse.urlencode({"db": "pubmed", "id": ",".join(pmids), "retmode": "xml"}).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "MyResearcher-Paper1-CLEF-TAR/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                xml_bytes = resp.read()
            break
        except Exception:
            if attempt == 3:
                raise
            time.sleep(1.5 * (attempt + 1))
    root = ET.fromstring(xml_bytes)
    out: dict[str, dict] = {}
    for art in root.findall(".//PubmedArticle"):
        pmid_el = art.find(".//MedlineCitation/PMID")
        if pmid_el is None or not pmid_el.text:
            continue
        pmid = pmid_el.text.strip()
        title_el = art.find(".//Article/ArticleTitle")
        title = "".join(title_el.itertext()).strip() if title_el is not None else ""
        abs_parts = []
        for ab in art.findall(".//Article/Abstract/AbstractText"):
            lbl = ab.attrib.get("Label")
            txt = "".join(ab.itertext()).strip()
            if txt:
                abs_parts.append(f"{lbl}: {txt}" if lbl else txt)
        abstract = " ".join(abs_parts).strip()
        out[pmid] = {"pmid": pmid, "title": title, "abstract": abstract}
    return out


def main() -> None:
    assert len(AUDITED_TOPICS) + len(EXCLUDED_50_AUDIT) == 50, "Must partition all 50 CLEF 2017 reviews"
    assert len({t["topic_id"] for t in AUDITED_TOPICS} | {t["topic_id"] for t in EXCLUDED_50_AUDIT}) == 50

    raw_topics, qrels = load_clef_topics_and_qrels()
    existing_raw = json.loads(EXISTING_CACHE.read_text(encoding="utf-8"))
    cached_docs: dict[str, dict] = {}
    if isinstance(existing_raw, dict):
        for k, v in existing_raw.items():
            if isinstance(v, dict):
                cached_docs[str(k)] = {
                    "pmid": str(v.get("pmid", k)),
                    "title": str(v.get("title", "")),
                    "abstract": str(v.get("abstract", "")),
                }
    elif isinstance(existing_raw, list):
        for v in existing_raw:
            cached_docs[str(v["pmid"])] = {
                "pmid": str(v["pmid"]),
                "title": str(v.get("title", "")),
                "abstract": str(v.get("abstract", "")),
            }

    rng = random.Random(SEED)
    selected_pmids: set[str] = set()
    # Keep ALL previously audited 1,181+ cached abstracts plus add deterministic qrels positives
    # and stratified candidate PMIDs for every one of the 24 eligible topics!
    for pmid, doc in cached_docs.items():
        if doc["title"] and len(doc["abstract"]) >= 80:
            selected_pmids.add(pmid)

    topic_qrel_summary: dict[str, dict] = {}
    for spec in AUDITED_TOPICS:
        tid = spec["topic_id"]
        info = raw_topics[tid]
        tq = qrels.get(tid, {})
        pos_pids = sorted([p for p, r in tq.items() if r > 0])
        neg_pids = sorted([p for p, r in tq.items() if r == 0])
        # Take up to 55 qrels positives + up to 55 stratified candidate negatives per topic
        pick_pos = pos_pids if len(pos_pids) <= 55 else sorted(rng.sample(pos_pids, 55))
        pick_neg = neg_pids if len(neg_pids) <= 55 else sorted(rng.sample(neg_pids, 55))
        selected_pmids.update(pick_pos)
        selected_pmids.update(pick_neg)
        topic_qrel_summary[tid] = {
            "title": info["title"],
            "n_official_pids": len(info["pids"]),
            "n_qrel_pos_total": len(pos_pids),
            "n_qrel_neg_total": len(neg_pids),
            "sampled_pos_pids": pick_pos,
            "sampled_neg_pids": pick_neg,
        }

    missing = sorted(p for p in selected_pmids if p not in cached_docs)
    print(f"Selected {len(selected_pmids)} unique PMIDs across 24 eligible CLEF 2017 reviews; cached={len(selected_pmids)-len(missing)}, fetching={len(missing)} from NCBI Entrez...")

    fetched: dict[str, dict] = {}
    batch_size = 200
    for i in range(0, len(missing), batch_size):
        batch = missing[i : i + batch_size]
        res = fetch_pubmed_batch(batch)
        fetched.update(res)
        print(f"  fetched batch {i//batch_size + 1}/{(len(missing)+batch_size-1)//batch_size}: got {len(res)}/{len(batch)}")
        if i + batch_size < len(missing):
            time.sleep(0.4)

    all_docs = {**cached_docs, **fetched}
    clean_docs = []
    for pmid in sorted(selected_pmids, key=lambda x: int(x)):
        doc = all_docs.get(pmid)
        if not doc:
            continue
        title = " ".join(doc["title"].split())
        abstract = " ".join(doc["abstract"].split())
        if title and len(abstract) >= 80:
            clean_docs.append({"pmid": pmid, "title": title, "abstract": abstract})

    print(f"Final clean shared abstract pool: {len(clean_docs)} PubMed abstracts (non-empty title & >=80-char abstract)")

    # Run transparent pre-frozen concept activity audit (ZERO pool-peeking edits; report exact hit counts)
    texts = [f"{d['title']}\n{d['abstract']}".lower() for d in clean_docs]
    vocab_topics = []
    total_concepts = 0
    active_concepts = 0
    for spec in AUDITED_TOPICS:
        tid = spec["topic_id"]
        compiled = [(name, pat, re.compile(pat, re.IGNORECASE)) for name, pat in spec["concepts"]]
        concept_records = []
        legal_count = 0
        multi_hit_count = 0
        hit_counts = [0] * len(compiled)
        for text in texts:
            hits = 0
            for idx, (_, _, rx) in enumerate(compiled):
                if rx.search(text):
                    hit_counts[idx] += 1
                    hits += 1
            if hits >= 1:
                legal_count += 1
            if hits >= 2:
                multi_hit_count += 1
        for idx, (name, pat, _) in enumerate(compiled):
            total_concepts += 1
            if hit_counts[idx] > 0:
                active_concepts += 1
            concept_records.append({"name": name, "regex": pat, "pool_hits": hit_counts[idx]})
        vocab_topics.append({
            "topic_id": tid,
            "split": spec["split"],
            "domain": spec["domain"],
            "title": topic_qrel_summary[tid]["title"],
            "n_official_pids": topic_qrel_summary[tid]["n_official_pids"],
            "n_qrel_pos_total": topic_qrel_summary[tid]["n_qrel_pos_total"],
            "k_concepts": len(concept_records),
            "k_active_in_pool": sum(1 for c in concept_records if c["pool_hits"] > 0),
            "pool_legal_count": legal_count,
            "pool_multi_hit_count": multi_hit_count,
            "concepts": concept_records,
            "qrel_pos_pmids_in_pool": [
                d["pmid"] for d in clean_docs if qrels.get(tid, {}).get(d["pmid"], 0) > 0
            ],
        })
        print(
            f"  {tid} [{spec['split']:5s}] k={len(concept_records):2d} active={vocab_topics[-1]['k_active_in_pool']:2d} "
            f"|P*|={legal_count:4d} multi={multi_hit_count:3d} ({100*multi_hit_count/max(1,legal_count):4.1f}%) "
            f"qrel_pos_in_pool={len(vocab_topics[-1]['qrel_pos_pmids_in_pool']):3d}"
        )

    print(f"Summary: 24 eligible topics, {active_concepts}/{total_concepts} active pre-frozen concepts, {len(clean_docs)} shared abstracts.")

    DATA_CORPUS_DIR.mkdir(parents=True, exist_ok=True)
    DATA_VOCAB_DIR.mkdir(parents=True, exist_ok=True)

    corpus_payload = {
        "schema_version": "Paper1ClefTarCorpus@v1",
        "source": "CLEF 2017 eHealth TAR (50 Cochrane DTA reviews) + official NCBI PubMed Entrez efetch",
        "seed": SEED,
        "document_count": len(clean_docs),
        "documents": clean_docs,
    }
    vocab_payload = {
        "schema_version": "Paper1ClefTarVocab@v1",
        "total_clef2017_reviews": 50,
        "eligible_review_count": len(vocab_topics),
        "excluded_review_count": len(EXCLUDED_50_AUDIT),
        "total_concepts": total_concepts,
        "active_concepts": active_concepts,
        "topics": vocab_topics,
        "excluded_reviews": EXCLUDED_50_AUDIT,
    }

    (DATA_CORPUS_DIR / "clef2017_shared_abstracts.json").write_text(
        json.dumps(corpus_payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (DATA_VOCAB_DIR / "clef2017_audited_vocab.json").write_text(
        json.dumps(vocab_payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    print("Wrote frozen corpus and vocab successfully.")


if __name__ == "__main__":
    main()
