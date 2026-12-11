"""Build the two college PBL documents from the project pipeline and results."""
from pathlib import Path
from copy import deepcopy

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
REAL = Path(r"C:\Users\Manjusha\Desktop\college\ml\New folder")
OUT = Path(__file__).resolve().parent
FIG_MASK = REAL / "outputs" / "phase1" / "region_mask.png"
FIG_SKILL = REAL / "outputs" / "phase1" / "skill_by_model.png"
FIG_SEASON = REAL / "outputs" / "eda" / "A2_seasonal_cycle.png"
FIG_TS = REAL / "outputs" / "eda" / "A1_timeseries_P_SPI_ONI.png"
FIG_ONI = REAL / "outputs" / "eda" / "B1_oni_spi_lag_heatmap.png"
FIG_FLOW = OUT / "flowchart_system.png"

TITLE = (
    "Seasonal Forecast of West-Coast Rainfall Extremes using "
    "Self-Supervised CNN Embeddings and the Oceanic Niño Index"
)
SHORT_TITLE = "SSL-CNN vs ONI for West-Coast SPI-3 Forecasts"
DOMAIN = "Machine Learning / Climate Informatics / Seasonal Forecasting"
AY = "2026-27"
SEM = "V"
DEPT = "Department of Artificial Intelligence and Data Science"
INST = "K. J. Somaiya Institute of Technology"
INST2 = "K J Somaiya Institute of Technology"

# Fill these before print-out
GUIDE = "[Name of the Guide]"
STUDENTS = [
    "Manjusha — (TY [A/B], Roll No.: ______)",
    "Student 2 — (TY [A/B], Roll No.: ______)",
    "Student 3 — (TY [A/B], Roll No.: ______)",
]
REPO = "[Insert GitHub/GitLab link]"


def set_run_font(run, name="Times New Roman", size=12, bold=False, italic=False, color=None):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    if color is not None:
        run.font.color.rgb = color


def add_p(doc, text, *, size=12, bold=False, italic=False, align="left", space_after=6, space_before=0, center=False):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.line_spacing = 1.15
    if center or align == "center":
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    elif align == "justify":
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    elif align == "right":
        p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = p.add_run(text)
    set_run_font(run, size=size, bold=bold, italic=italic)
    return p


def add_mixed(doc, parts, *, align="justify", space_after=8, space_before=0, size=12):
    """parts: list of (text, bold, italic)."""
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.line_spacing = 1.15
    p.alignment = {
        "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
        "center": WD_ALIGN_PARAGRAPH.CENTER,
        "left": WD_ALIGN_PARAGRAPH.LEFT,
        "right": WD_ALIGN_PARAGRAPH.RIGHT,
    }[align]
    for text, bold, italic in parts:
        run = p.add_run(text)
        set_run_font(run, size=size, bold=bold, italic=italic)
    return p


def heading(doc, text, level=1):
    p = doc.add_heading(text, level=level)
    for run in p.runs:
        set_run_font(run, size=14 if level == 1 else 12, bold=True)
        run.font.color.rgb = RGBColor(0, 0, 0)
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after = Pt(6)
    return p


def set_cell_shading(cell, hex_color):
    tc = cell._tePr if hasattr(cell, "_tePr") else cell._tc
    tcPr = tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), hex_color)
    shd.set(qn("w:val"), "clear")
    tcPr.append(shd)


def shade(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), color)
    shd.set(qn("w:val"), "clear")
    tcPr.append(shd)


def set_cell_text(cell, text, *, bold=False, size=10, center=False):
    cell.text = ""
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if center else WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.space_before = Pt(2)
    run = p.add_run(text)
    set_run_font(run, size=size, bold=bold)


def add_table(doc, headers, rows, col_widths=None):
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for j, h in enumerate(headers):
        set_cell_text(table.rows[0].cells[j], h, bold=True, size=10, center=True)
        shade(table.rows[0].cells[j], "1F4E79")
        for run in table.rows[0].cells[j].paragraphs[0].runs:
            run.font.color.rgb = RGBColor(255, 255, 255)
    for i, row in enumerate(rows):
        for j, val in enumerate(row):
            set_cell_text(table.rows[i + 1].cells[j], str(val), size=10, center=True)
            if i % 2 == 1:
                shade(table.rows[i + 1].cells[j], "F2F2F2")
    if col_widths:
        for row in table.rows:
            for j, w in enumerate(col_widths):
                row.cells[j].width = Inches(w)
    doc.add_paragraph().paragraph_format.space_after = Pt(6)
    return table


def add_page_number(section):
    footer = section.footer
    footer.is_linked_to_previous = False
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run("Page ")
    set_run_font(run, size=10)
    fld1 = OxmlElement("w:fldChar")
    fld1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    fld2 = OxmlElement("w:fldChar")
    fld2.set(qn("w:fldCharType"), "end")
    r2 = p.add_run()
    r2._r.append(fld1)
    r2._r.append(instr)
    r2._r.append(fld2)
    set_run_font(r2, size=10)


def configure_doc(doc, *, landscape=False):
    section = doc.sections[0]
    section.page_width = Inches(11.69 if landscape else 8.27)
    section.page_height = Inches(8.27 if landscape else 11.69)
    section.left_margin = Cm(2.54)
    section.right_margin = Cm(2.54)
    section.top_margin = Cm(2.0)
    section.bottom_margin = Cm(2.0)
    styles = doc.styles
    styles["Normal"].font.name = "Times New Roman"
    styles["Normal"].font.size = Pt(12)
    styles["Normal"]._element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    add_page_number(section)


def page_break(doc):
    doc.add_page_break()


# ---------------------------------------------------------------------------
# Document 1: two-page / one-page project summary
# ---------------------------------------------------------------------------
def build_two_page():
    doc = Document()
    configure_doc(doc)

    add_p(doc, INST, size=16, bold=True, align="center", space_after=2)
    add_p(doc, DEPT, size=13, bold=True, align="center", space_after=2)
    add_p(doc, "Project-Based Learning (PBL) – One Page Project Summary", size=13, bold=True, align="center", space_after=8)
    add_p(doc, f"Academic Year: {AY}                         |                         Semester: {SEM}", size=12, align="center", space_after=12)

    heading(doc, "1. PROJECT DATA", 1)
    add_mixed(doc, [("Project Title: ", True, False), (TITLE, False, False)], align="left", space_after=4)
    add_mixed(doc, [("Project Domain: ", True, False), (DOMAIN, False, False)], align="left", space_after=4)
    add_mixed(doc, [("Project Guide: ", True, False), (GUIDE, False, False)], align="left", space_after=4)
    add_mixed(doc, [("Team Members: ", True, False), ("; ".join(STUDENTS), False, False)], align="left", space_after=8)

    heading(doc, "2. EXECUTIVE SUMMARY", 1)
    add_p(
        doc,
        "This project tests whether a self-supervised CNN embedding of CHIRPS rainfall-anomaly maps "
        "improves 1–3 month lead forecasts of west-coast SPI-3 compared with an Oceanic Niño Index (ONI) "
        "baseline and simpler embeddings. Monthly CHIRPS v3 GeoTIFFs were clipped to India, regridded from "
        "0.05° to 0.25°, and aligned with NOAA ONI. A leakage-controlled rolling-origin pipeline (climatology, "
        "persistence, ONI ridge, LSTM-ONI, LSTM-PCA, random CNN, SSL-CNN) was run on Google Colab with "
        "SYNTHETIC=False in chirps_oni_full_pipeline.ipynb. On real data, ONI ridge is the only model with "
        "clear positive monsoon skill; SSL-CNN does not beat ONI or climatology on the pooled test set.",
        align="justify",
    )

    heading(doc, "3. PROBLEM STATEMENT", 1)
    add_p(
        doc,
        "Seasonal drought and excess-rain risk along India’s west coast (Konkan–Kerala) is often forecast "
        "from large-scale indices such as ONI. The open gap is whether the spatial structure of recent "
        "rainfall anomaly fields contains extra lead-1 to lead-3 skill for region-mean SPI-3 after ONI and "
        "calendar month are already known, without leaking future information into training.",
        align="justify",
    )

    heading(doc, "4. KEY OBJECTIVES", 1)
    objs = [
        "Build a leakage-safe expanding-window pipeline that maps India-clipped CHIRPS and ONI to west-coast SPI-3 at leads 1, 2 and 3 months.",
        "Compare seven models: climatology, persistence, ONI ridge, LSTM on ONI, LSTM on PCA, LSTM on a random CNN, and LSTM on an SSL-pretrained CNN.",
        "Report ACC, RMSE and MSESS with year-block bootstrap 95% confidence intervals and paired tests of SSL versus each baseline.",
        "Apply an explicit decision rule: retain SSL-CNN only if it beats ONI ridge, LSTM-ONI, PCA and random-CNN on MSESS with CIs excluding zero.",
    ]
    for i, o in enumerate(objs, 1):
        add_p(doc, f"{i}. {o}", align="justify", space_after=4)

    heading(doc, "5. METHODOLOGY & TECH STACK", 1)
    add_mixed(doc, [
        ("Algorithms/Models: ", True, False),
        ("Gamma SPI-3; per-pixel monthly z-scores; PCA (8 PCs); masked-patch convolutional autoencoder "
         "(SSL); LSTM (6-month history); seasonally interacted ONI ridge; climatology and persistence baselines; "
         "year-block bootstrap (B = 2000).", False, False),
    ], align="justify", space_after=4)
    add_mixed(doc, [
        ("Tools & Frameworks: ", True, False),
        ("Python, NumPy, pandas, SciPy, Matplotlib, TensorFlow/Keras, rasterio, GeoPandas, Jupyter "
         "(chirps_oni_full_pipeline.ipynb).", False, False),
    ], align="justify", space_after=4)
    add_mixed(doc, [
        ("Dataset Used: ", True, False),
        ("CHIRPS v3.0 monthly rainfall GeoTIFFs clipped to the India boundary (data/india_clean), block-averaged "
         "5×5 from 0.05° to 0.25°; NOAA Oceanic Niño Index (oni.ascii / NOAA_ONI.csv). Expanding-window test years 2012–2026.", False, False),
    ], align="justify", space_after=4)
    add_mixed(doc, [
        ("Hardware/Environment: ", True, False),
        ("Google Colab (real-data mode, SYNTHETIC=False); local follow-up EDA on the clipped TIFFs.", False, False),
    ], align="justify", space_after=8)

    heading(doc, "6. OUTCOMES & DELIVERABLES", 1)
    add_p(
        doc,
        "Delivered: Colab notebook chirps_oni_full_pipeline.ipynb (download, clip-to-India TIFFs, models, scoring); "
        "real west-coast mask; predictions/metrics/paired-difference/seed-spread CSVs; skill and EDA figures; "
        "this two-page summary and the full minor-project report.",
        align="justify",
    )
    add_mixed(doc, [
        ("Working Prototype/Model: ", True, False),
        ("Seven forecast heads with fold-wise SSL pretraining and year-block bootstrap. Real CHIRPS run: "
         "15 test years (2012–2026), 516 scored rows.", False, False),
    ], align="justify", space_after=4)
    add_mixed(doc, [
        ("Code Repository: ", True, False),
        (REPO, False, False),
    ], align="left", space_after=4)
    add_mixed(doc, [
        ("Key Findings: ", True, False),
        ("Pooled (all months) MSESS is near zero even for ONI ridge (0.009 / 0.002 / −0.004 at leads 1 / 2 / 3). "
        "Monsoon-ending SPI-3 is the usable target: ONI ridge MSESS 0.16 / 0.08 / 0.08. SSL-CNN is below climatology "
        "on the pooled set (−0.12 / −0.10 / −0.13) and significantly worse than ONI ridge (paired p_gt0 ≈ 0.01–0.005). "
        "EDA still finds leftover May map signal after ONI, so the SSL miss is treated as a method limit (frozen CNN, "
        "hist=6, near-zero pattern persistence), not proof that maps are useless.", False, False),
    ], align="justify", space_after=16)

    add_p(doc, "Project Guide Name and sign:", size=12, bold=True, space_after=20)
    add_p(doc, f"Name: {GUIDE}", size=12, space_after=4)
    add_p(doc, "Signature: _______________________            Date: ______________", size=12, space_after=4)

    path = OUT / "PBL_One_Page_Project_Summary.docx"
    doc.save(path)
    return path


# ---------------------------------------------------------------------------
# Document 2: full minor project report
# ---------------------------------------------------------------------------
def cover_page(doc):
    for _ in range(2):
        add_p(doc, "", space_after=0)
    add_p(doc, INST2, size=18, bold=True, align="center", space_after=4)
    add_p(doc, "An Autonomous Institute Permanently Affiliated to University of Mumbai.", size=12, italic=True, align="center", space_after=28)
    add_p(doc, "A Project Based Learning Report On", size=14, bold=True, align="center", space_after=12)
    add_p(doc, f"“{TITLE}”", size=16, bold=True, align="center", space_after=28)
    add_p(doc, "SUBMITTED BY", size=13, bold=True, align="center", space_after=8)
    for s in STUDENTS:
        add_p(doc, s, size=12, align="center", space_after=2)
    add_p(doc, "", space_after=12)
    add_p(doc, "Guide", size=13, bold=True, align="center", space_after=4)
    add_p(doc, GUIDE, size=12, align="center", space_after=24)
    add_p(doc, DEPT, size=13, bold=True, align="center", space_after=4)
    add_p(doc, AY, size=14, bold=True, align="center", space_after=4)


def certificate_page(doc):
    page_break(doc)
    add_p(doc, INST2, size=16, bold=True, align="center", space_after=2)
    add_p(doc, "UNIVERSITY OF MUMBAI", size=14, bold=True, align="center", space_after=16)
    add_p(doc, "CERTIFICATE", size=18, bold=True, align="center", space_after=16)
    add_p(
        doc,
        f"This is to certify that the project titled “{TITLE}” is completed under my supervision "
        f"and guidance in partial fulfilment of the requirements of the course  Project Based Learning - "
        f"Minor Project Lab-1, by the following students:",
        align="justify",
        space_after=10,
    )
    for s in STUDENTS:
        add_p(doc, s.replace(" — ", " — "), size=12, align="center", space_after=2)
    add_p(
        doc,
        f"The course is a part of semester {SEM} of the {DEPT} during the academic year 2026-2027. "
        f"The said work has been assessed and is found to be satisfactory.",
        align="justify",
        space_after=36,
    )
    add_p(doc, f"(Internal guide name and sign.)                    (External Examiner name and sign.)", size=12, align="center", space_after=8)
    add_p(doc, GUIDE + "                                    _______________________________", size=12, align="center", space_after=20)
    add_p(doc, "College seal", size=12, bold=True, align="right", space_after=4)


def toc_page(doc):
    page_break(doc)
    add_p(doc, "Table of Contents", size=16, bold=True, align="center", space_after=16)
    rows = [
        ("1", "Introduction", "4"),
        ("2", "Aim & Objective", "5"),
        ("3", "Literature Survey", "5"),
        ("4", "Social Impact/Effect of Problem", "6"),
        ("5", "System Design", "7"),
        ("6", "Flow Chart", "8"),
        ("7", "System Implementation", "9"),
        ("8", "Results and Analysis", "10"),
        ("9", "Conclusion", "13"),
        ("10", "References", "14"),
    ]
    add_table(doc, ["Sr.No", "Content", "Page No."], rows, col_widths=[1.0, 4.5, 1.2])


def chapter_intro(doc):
    page_break(doc)
    heading(doc, "1. Introduction", 1)
    add_p(
        doc,
        "Seasonal rainfall extremes on India’s west coast affect agriculture, water supply, flooding and "
        "hydropower. A standard climate predictor of Indian summer monsoon rainfall is the El Niño–Southern "
        "Oscillation, commonly summarised by the Oceanic Niño Index (ONI). Index-only models are simple and "
        "interpretable, but they discard the spatial pattern of recent rainfall anomalies over the subcontinent.",
        align="justify",
    )
    add_p(
        doc,
        "This minor project asks a narrow, testable question: after ONI and calendar month are known at "
        "issue time t, does a learned embedding of the last months of rainfall-anomaly maps add skill for "
        "the 3-month Standardized Precipitation Index (SPI-3) of a west-coast strip at leads of 1, 2 and 3 "
        "months? The embedding is a convolutional encoder pretrained by masked-patch reconstruction "
        "(self-supervised learning, SSL) on fields that are available only up to the training cut-off of each fold.",
        align="justify",
    )
    add_p(
        doc,
        "The work is organised as Phase 1 of a larger PBL. Phase 1 implements the data path, leakage rules, "
        "baselines and the SSL-CNN versus ONI comparison on one region. Later phases (not claimed here) would "
        "add more regions, IOD, and impact labels only if SSL survives the ONI and simpler-embedding tests.",
        align="justify",
    )
    add_p(
        doc,
        "The experiment was executed in real-data mode on Google Colab (CFG[\"SYNTHETIC\"] = False) using "
        "chirps_oni_full_pipeline.ipynb. Part A downloads NOAA ONI, the India ADM0 boundary, and CHIRPS v3 "
        "monthly GeoTIFFs, clipping each global TIFF to India into data/india_clean. Part B regrids 0.05° to "
        "0.25°, builds the west-coast mask, and runs the rolling-origin comparison. Test years are 2012–2026 "
        "(516 prediction rows after dropping incomplete targets). A companion EDA notebook/script on the "
        "clipped CHIRPS record is used to interpret why ONI wins on monsoon SPI-3 and why a 6-month CNN history "
        "is a weak match to these maps.",
        align="justify",
    )


def chapter_aim(doc):
    heading(doc, "2. Aim & Objective", 1)
    add_p(doc, "Aim", size=13, bold=True, space_after=4)
    add_p(
        doc,
        "To design and evaluate a leakage-controlled machine-learning pipeline that tests whether an "
        "SSL-pretrained CNN embedding of rainfall anomaly fields improves 1–3 month forecasts of west-coast "
        "SPI-3 beyond ONI-only and simpler-embedding baselines.",
        align="justify",
    )
    add_p(doc, "Objectives", size=13, bold=True, space_after=4)
    objs = [
        "Define a west-coast target: region-mean SPI-3 over land within 1° of the ocean inside a Konkan–Kerala box, using the largest connected coastal piece only.",
        "Enforce expanding-window rolling origin (one test year per fold). Fit climatology, SPI gamma parameters, PCA, SSL, and feature scaling only on frames before the test year, with a gap so training targets do not overlap test issue months.",
        "Implement seven models: climatology, persistence, ONI ridge (lags 0–2 interacted with target-season phase), LSTM on ONI + month harmonics, LSTM on 8 PCs + ONI, LSTM on a randomly initialised CNN embedding + ONI, and LSTM on an SSL CNN embedding + ONI.",
        "Score ACC, RMSE and MSESS versus climatology, with 95% year-block bootstrap intervals and paired bootstrap differences of SSL minus each baseline.",
        "Use a pre-registered decision rule: the SSL claim survives only if those paired CIs versus ONI ridge, LSTM-ONI, PCA and random-CNN all exclude zero on the positive side.",
    ]
    for i, o in enumerate(objs, 1):
        add_p(doc, f"{i}. {o}", align="justify", space_after=4)


def chapter_lit(doc):
    heading(doc, "3. Literature Survey", 1)
    add_p(
        doc,
        "Rainfall products. Climate Hazards Group InfraRed Precipitation with Station data (CHIRPS) blends "
        "satellite infrared estimates with station observations and is widely used for drought monitoring in "
        "data-sparse regions (Funk et al., 2015). The pipeline is written for CHIRPS v3 monthly GeoTIFFs, "
        "regridded by 5×5 block averaging from 0.05° to 0.25° so that a coarse cell is valid when at least "
        "half of its native cells are finite.",
        align="justify",
    )
    add_p(
        doc,
        "Drought index. The Standardized Precipitation Index (McKee et al., 1993) fits a distribution "
        "(here a gamma with a zero-mass correction) to accumulated precipitation and transforms it to a "
        "standard normal. SPI-3 is a common 3-month drought/wetness scale. Parameters are estimated "
        "per calendar month on training years only so that test SPI values are out-of-sample.",
        align="justify",
    )
    add_p(
        doc,
        "ENSO and the Indian monsoon. The Oceanic Niño Index is the 3-month running SST anomaly in Niño 3.4 "
        "and is NOAA’s operational ENSO index. Indian monsoon rainfall has a well-documented ENSO teleconnection "
        "(e.g. Walker-type work; later reviews by Gadgil and by Kumar, Rajagopalan and Cane). Index regression "
        "is therefore the natural strong baseline: if SSL cannot beat ONI, the spatial rainfall field is not "
        "adding usable lead for this target.",
        align="justify",
    )
    add_p(
        doc,
        "Deep learning for climate. Convolutional networks have been used to forecast ENSO itself from SST maps "
        "(Ham, Kim and Luo, 2019) and to extract spatial predictors of precipitation. Those studies motivate "
        "a CNN over anomaly maps, but they do not justify skipping a simple ONI baseline or ignoring leakage "
        "from overlapping seasonal windows.",
        align="justify",
    )
    add_p(
        doc,
        "Self-supervised pretraining. Masked reconstruction (as in MAE-style pretraining; He et al., 2022) "
        "lets an encoder learn spatial structure without labels. This project uses masked-patch reconstruction "
        "of z-scored rainfall fields, with loss upweighted on hidden land cells. A random (untrained) CNN with "
        "the same architecture is kept as a control so that any SSL gain can be separated from “a CNN was used”.",
        align="justify",
    )
    add_p(
        doc,
        "Verification. Seasonal forecast skill is reported with anomaly correlation (ACC), RMSE, and mean squared "
        "error skill score versus climatology (MSESS), following standard forecast-verification practice "
        "(Wilks; WMO). Uncertainty is obtained by bootstrapping test years rather than months, because months "
        "inside a monsoon are dependent. Paired bootstrap on MSESS differences is used for model comparison.",
        align="justify",
    )
    add_p(
        doc,
        "Gap addressed. Many student and research prototypes train a deep model on rainfall maps and report "
        "in-sample or randomly split skill. The gap this project targets is a fold-wise, leakage-controlled "
        "comparison of SSL spatial embeddings against ONI and against PCA on the same west-coast SPI-3 task.",
        align="justify",
    )


def chapter_social(doc):
    heading(doc, "4. Social Impact/Effect of Problem", 1)
    add_p(
        doc,
        "Effect of the problem. Late or false seasonal outlooks for the west-coast monsoon affect kharif sowing, "
        "municipal water rationing, landslide and flood preparedness in the Western Ghats, and reservoir rule "
        "curves. A dry JJA/JAS SPI-3 in Konkan–Kerala is not only an agricultural statistic; it is a household "
        "and disaster-management problem. Conversely, over-confident “deep learning will beat ONI” claims can "
        "push agencies toward black-box tools that fail in El Niño years when the index was the real signal.",
        align="justify",
    )
    add_p(
        doc,
        "Intended impact of this work. The project does not deploy an operational forecast. Its social value at "
        "the minor-project stage is methodological: (i) a transparent ONI baseline so that extra model complexity "
        "must earn its keep; (ii) a west-coast spatial target that matches a populated, monsoon-exposed strip; "
        "(iii) a written decision rule that prevents claiming SSL skill from a lucky seed. On this CHIRPS run SSL "
        "does not beat ONI; the honest public message is that the index already carries the usable monsoon signal "
        "for this region and lead under the current DL design—which is still useful for practitioners.",
        align="justify",
    )
    add_p(
        doc,
        "Ethics and limits. Gridded rainfall products have coastal and orographic error. SPI is precipitation-only "
        "and does not measure floods from short cloudbursts. Negative DL skill must not be hidden; El Niño-year "
        "advisories are not justified by these scores. Any later use in advisory products would need official data "
        "licences, bias checks, and human forecast offices in the loop.",
        align="justify",
    )


def chapter_design(doc):
    heading(doc, "5. System Design", 1)
    add_p(doc, "5.1 Target and issue time", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "At issue month t the system may use rainfall and ONI information ending at t. The predictand is SPI-3 "
        "of the 3-month window that starts lead months after t (leads ∈ {1, 2, 3}). The window therefore never "
        "includes months already known at issue time. SPI-3 is computed from the west-coast region-mean monthly "
        "rainfall. Monsoon-focused scores use target windows ending in August or September (JJA/JAS). El Niño "
        "subsets use issue-month ONI ≥ 0.5.",
        align="justify",
    )
    add_p(doc, "5.2 Spatial mask", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "Land is cells that are finite in more than half of the months. The coast mask keeps land inside "
        "latitudes 8.0–20.5°N and longitudes 72.5–77.0°E whose distance to a non-land cell is at most 1.0°. "
        "If several connected pieces exist, only the largest is kept (islands dropped). Figure 1 shows the "
        "resulting India land mask and the Konkan–Kerala coastal strip on the real 0.25° CHIRPS grid.",
        align="justify",
    )
    if FIG_MASK.exists():
        add_p(doc, "Figure 1. Land mask (1) and west-coast region (2) on the 0.25° CHIRPS grid.", size=10, italic=True, align="center", space_after=4)
        doc.add_picture(str(FIG_MASK), width=Inches(4.4))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER

    add_p(doc, "5.3 Feature families", size=12, bold=True, space_after=4, space_before=8)
    add_p(
        doc,
        "All sequence models see 6 months of history ending at t, plus month sine/cosine. Families are: "
        "(i) ONI only; (ii) 8 leading PCs of land z-score fields fit on training frames, concatenated with ONI; "
        "(iii) 16-D CNN embedding of the padded 120×120 two-channel field (anomaly, land mask), concatenated with ONI. "
        "The CNN is either randomly initialised (randcnn) or pretrained with SSL on training frames only.",
        align="justify",
    )
    add_p(doc, "5.4 SSL CNN", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "The encoder is four stride-2 Conv2D blocks (16-32-64-64 filters) then a dense embedding of size 16. "
        "The decoder is a dense reshape to 8×8×64, four Conv2DTranspose blocks, a 1-channel head, and a crop "
        "back to 120×120. Training hides six random 20×20 patches per sample and reconstructs the anomaly field "
        "with a land-masked MSE that upweights hidden cells. Default: 40 SSL epochs, 5 seeds, embedding frozen "
        "into the LSTM head (80 epochs, LSTM width 16, dropout, L2).",
        align="justify",
    )
    add_p(doc, "5.5 Baselines and evaluation", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "Climatology predicts 0 in SPI space. Persistence copies current SPI-3 to all leads. ONI ridge uses ONI "
        "at lags 0, 1, 2 interacted with sine/cosine of the target-window centre month (ridge α = 3). "
        "Folds: expanding window, first test year 2012 through 2026 (15 folds). "
        "Deep models are averaged over 5 seeds. Metrics use year-level sums so the bootstrap resamples years.",
        align="justify",
    )
    add_p(doc, "5.6 Module layout", size=12, bold=True, space_after=4)
    add_table(
        doc,
        ["Module", "Role"],
        [
            ["Config (CFG)", "Paths, leads, hist=6, SSL/LSTM epochs, bootstrap, region box"],
            ["Data loaders", "CHIRPS GeoTIFF clip-to-India, 5×5 regrid, NOAA ONI CSV"],
            ["Mask / SPI", "Land-coast geometry; region-mean P; SPI-3 gamma fit per fold"],
            ["Encoders", "PCA, random CNN, SSL autoencoder"],
            ["Heads", "Ridge; LSTM; climatology; persistence"],
            ["run_fold", "Train/test indices, predictions, seed columns"],
            ["Evaluation", "metrics.csv, paired_differences.csv, seed_spread.csv, skill plot"],
        ],
        col_widths=[1.8, 4.8],
    )


def chapter_flow(doc):
    heading(doc, "6. Flow Chart", 1)
    add_p(
        doc,
        "Figure 2 shows the runtime control flow. In the Colab run the data source is clipped CHIRPS + NOAA ONI. "
        "Every statistical fit (climatology, SPI, PCA, SSL, scalers) is inside the fold and uses frames up to "
        "December of year Y−1, with training issue months whose target windows also end by that date.",
        align="justify",
    )
    if FIG_FLOW.exists():
        doc.add_picture(str(FIG_FLOW), width=Inches(5.8))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_p(doc, "Figure 2. End-to-end flow of the Phase-1 evaluation pipeline.", size=10, italic=True, align="center")
    add_p(doc, "Narrative of the flow", size=12, bold=True, space_after=4)
    steps = [
        "Load monthly rainfall cube R(t, lat, lon) and align ONI so that ONI[t] is the season ending at month t.",
        "Build land and west-coast masks; compute region-mean rainfall and 3-month sums.",
        "For each test year Y from 2012 onward: fit SPI and z-score climatology on months ≤ Dec(Y−1).",
        "Form training issue indices whose SPI-3 targets (including lead 3) do not extend into the test year.",
        "Fit ONI ridge and, for each of 5 seeds, LSTM-ONI, LSTM-PCA, random-CNN+LSTM, SSL-CNN+LSTM.",
        "Write test-year predictions; concatenate folds; bootstrap years; write CSVs and the MSESS figure.",
        "Apply the decision rule on paired MSESS differences; do not promote SSL if ONI or PCA ties or wins.",
    ]
    for i, s in enumerate(steps, 1):
        add_p(doc, f"{i}. {s}", align="justify", space_after=3)


def chapter_impl(doc):
    heading(doc, "7. System Implementation", 1)
    add_p(doc, "7.1 Environment", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "The production run is chirps_oni_full_pipeline.ipynb on Google Colab with SYNTHETIC=False. Part A uses "
        "requests, rasterio and GeoPandas to fetch NOAA ONI, the geoBoundaries India polygon, and CHIRPS v3 "
        "monthly TIFFs, writing India-clipped GeoTIFFs to data/india_clean. Part B uses NumPy, pandas, SciPy "
        "(ndimage, gamma SPI), Matplotlib and TensorFlow/Keras. Each expanding-window fold retrains SSL "
        "(40 epochs × 5 seeds) and four LSTM heads, so the Colab GPU/CPU job is long-running. Local EDA "
        "(chirps_oni_eda.py) was used after the forecast run to diagnose ONI, IOD and map residuals.",
        align="justify",
    )
    add_p(doc, "7.2 Configuration (as run)", size=12, bold=True, space_after=4)
    add_table(
        doc,
        ["Item", "Value"],
        [
            ["SYNTHETIC", "False (Colab real CHIRPS run)"],
            ["Notebook", "chirps_oni_full_pipeline.ipynb"],
            ["Grid", "120 × 117 at 0.25°; CNN padded to 120 × 120"],
            ["Leads / SPI / history", "1, 2, 3 months / SPI-3 / 6 months"],
            ["Embedding / PCs / seeds", "16-D / 8 PCs / 5 seeds"],
            ["SSL epochs / LSTM epochs", "40 / 80"],
            ["Bootstrap", "2000 year resamples"],
            ["Test years", "2012–2026 (15 folds, 516 scored rows)"],
        ],
        col_widths=[2.4, 4.2],
    )
    add_p(doc, "7.3 Leakage controls (implemented, not optional)", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "Per-pixel monthly means and standard deviations, SPI gamma parameters, PCA loadings, SSL weights, "
        "and LSTM/ridge scalers are fit on training frames only. A training issue month is kept only if even "
        "the longest lead’s SPI window ends by the training cut-off. ONI at issue t uses the season ending at t, "
        "which is the quantity available in real time. Deep-model seeds are averaged; per-seed MSESS is stored "
        "so that seed noise can be compared with model gaps.",
        align="justify",
    )
    add_p(doc, "7.4 Outputs", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "The Colab run writes outputs/phase1/: region_mask.png, predictions.csv (516 rows), metrics.csv, "
        "paired_differences.csv, seed_spread.csv and skill_by_model.png. EDA writes outputs/eda/ (seasonal cycle, "
        "ONI/IOD lag heatmaps, residual maps, prediction-error diagnostics). These files are the evidence pack for Chapter 8.",
        align="justify",
    )


def chapter_results(doc):
    heading(doc, "8. Results and Analysis", 1)
    add_p(
        doc,
        "Scope. All forecast tables are from the Google Colab real-data run of chirps_oni_full_pipeline.ipynb "
        "(SYNTHETIC=False) on India-clipped CHIRPS GeoTIFFs and NOAA ONI. Expanding-window test years are "
        "2012–2026 (15 folds). Lead 1 has n = 173 rows; lead 2, 172; lead 3, 171 (516 rows in total). "
        "EDA diagnostics use the clipped monthly record and the same west-coast mask.",
        align="justify",
    )
    add_p(doc, "8.1 Observed west-coast rainfall", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "Region-mean rainfall is strongly seasonal, peaking in July (order 1000 mm/month). SPI-3 on this strip "
        "shows known dry monsoon years such as 2002 and 2015; 2009 is not dry here, so all-India drought labels "
        "must not be copied onto Konkan–Kerala SPI. Median pixel–region correlation is about 0.94, so the strip "
        "mean is a coherent target.",
        align="justify",
    )
    if FIG_SEASON.exists():
        doc.add_picture(str(FIG_SEASON), width=Inches(6.2))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_p(doc, "Figure 3. Seasonal cycle of west-coast region-mean rainfall and SPI-3 standard deviation by ending month.", size=10, italic=True, align="center")
    if FIG_TS.exists():
        doc.add_picture(str(FIG_TS), width=Inches(6.2))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_p(doc, "Figure 4. West-coast P, SPI-3 and ONI/IOD, 2001–2017 (shaded years mark selected dry spells).", size=10, italic=True, align="center")

    add_p(doc, "8.2 ONI as a monsoon driver", size=12, bold=True, space_after=4, space_before=8)
    add_p(
        doc,
        "Lag correlations of ONI with SPI-3 are strongest for windows ending in August–September (monsoon), "
        "with mean lag correlation about r ≈ −0.64 near lag 0 relative to SPI end. Monsoon SPI R² is about 0.44 "
        "for ONI, 0.11 for IOD, and 0.54 for ONI+IOD (August ONI R² = 0.51; ONI+IOD = 0.66). After removing ONI "
        "from August SPI, May west-coast mean z still correlates with the residual at about 0.50, so a map signal "
        "exists beyond the index. CHIRPS anomaly patterns barely persist (lag-1 pattern correlation ≈ 0.03), which "
        "is a poor match to a frozen CNN plus a 6-month LSTM.",
        align="justify",
    )
    if FIG_ONI.exists():
        doc.add_picture(str(FIG_ONI), width=Inches(5.8))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_p(doc, "Figure 5. Corr(ONI(t−k), SPI-3(t)) by SPI ending month. Strong negative monsoon (A/S) relationship.", size=10, italic=True, align="center")

    add_p(doc, "8.3 MSESS versus climatology (all months)", size=12, bold=True, space_after=4, space_before=8)
    add_p(
        doc,
        "Table 1. MSESS vs climatology on the pooled test set (all calendar months). Positive means the model beats climatology.",
        size=11,
        italic=True,
        align="justify",
        space_after=4,
    )
    add_table(
        doc,
        ["Model", "Lead 1", "Lead 2", "Lead 3"],
        [
            ["climatology", "0.000", "0.000", "0.000"],
            ["persistence", "−0.611", "−0.728", "−0.704"],
            ["oni_ridge", "0.009", "0.002", "−0.004"],
            ["lstm_oni", "−0.023", "−0.024", "0.007"],
            ["lstm_pca", "−0.303", "−0.302", "−0.215"],
            ["lstm_randcnn", "−0.148", "−0.106", "−0.074"],
            ["lstm_ssl", "−0.119", "−0.097", "−0.129"],
        ],
        col_widths=[1.8, 1.4, 1.4, 1.4],
    )
    add_p(
        doc,
        "Pooled over all months, even ONI ridge is essentially tied with climatology (MSESS ≈ 0). Persistence is "
        "strongly negative. All spatial DL heads are worse than climatology. This is expected: dry-season SPI-3 on "
        "a wet-coast strip is noisy, so skill must be read on monsoon targets, not on the year-round pool.",
        align="justify",
    )
    if FIG_SKILL.exists():
        doc.add_picture(str(FIG_SKILL), width=Inches(6.3))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_p(doc, "Figure 6. MSESS by model and lead for all / monsoon / El Niño subsets, with 95% year-bootstrap bars (real CHIRPS).", size=10, italic=True, align="center")

    add_p(doc, "8.4 Monsoon and El Niño subsets", size=12, bold=True, space_after=4, space_before=8)
    add_p(
        doc,
        "Monsoon-ending windows (n = 29 per lead): ONI ridge MSESS 0.158 / 0.082 / 0.081, the only clearly "
        "positive skill. LSTM-ONI is near zero (0.038 / −0.004 / 0.009). SSL is negative (−0.153 / −0.123 / −0.094). "
        "El Niño issue months (n = 47): every model including ONI ridge has negative MSESS. Ridge still beats SSL "
        "on squared error in about 60% of cases overall, but El Niño-conditioned drought/flood prediction is not supported.",
        align="justify",
    )
    add_p(doc, "8.5 Paired tests (SSL minus baseline, all months)", size=12, bold=True, space_after=4)
    add_p(doc, "Table 2. Difference in MSESS: lstm_ssl − baseline. p_gt0 is the fraction of year-bootstrap samples with a positive difference.", size=11, italic=True, align="justify", space_after=4)
    add_table(
        doc,
        ["Lead", "vs", "Δ MSESS", "95% CI", "p_gt0"],
        [
            ["1", "oni_ridge", "−0.128", "[−0.249, −0.024]", "0.011"],
            ["1", "lstm_oni", "−0.097", "[−0.243, 0.028]", "0.068"],
            ["1", "lstm_pca", "+0.183", "[0.014, 0.367]", "0.987"],
            ["1", "lstm_randcnn", "+0.028", "[−0.067, 0.111]", "0.716"],
            ["2", "oni_ridge", "−0.099", "[−0.209, −0.005]", "0.020"],
            ["2", "lstm_oni", "−0.073", "[−0.211, 0.047]", "0.127"],
            ["2", "lstm_pca", "+0.205", "[0.027, 0.383]", "0.989"],
            ["2", "lstm_randcnn", "+0.010", "[−0.105, 0.111]", "0.578"],
            ["3", "oni_ridge", "−0.125", "[−0.222, −0.030]", "0.005"],
            ["3", "lstm_oni", "−0.136", "[−0.232, −0.037]", "0.006"],
            ["3", "lstm_pca", "+0.087", "[−0.052, 0.233]", "0.879"],
            ["3", "lstm_randcnn", "−0.055", "[−0.179, 0.072]", "0.223"],
        ],
        col_widths=[0.9, 1.5, 1.2, 1.8, 0.9],
    )
    add_p(
        doc,
        "Decision-rule outcome on real CHIRPS: the SSL claim does not survive. SSL is significantly worse than "
        "ONI ridge at all three leads (CIs exclude zero on the negative side). It is worse than LSTM-ONI at lead 3. "
        "It does beat PCA at leads 1–2, so a learned CNN is not worse than 8 PCs, but it does not significantly "
        "beat the untrained CNN. SSL is therefore not promoted to Phase 2 under the pre-registered rule.",
        align="justify",
    )
    add_p(doc, "8.6 Seed spread", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "LSTM-ONI seed SD of MSESS is about 0.03–0.04. SSL seed SD is larger (0.10–0.15), and the ensemble SSL "
        "MSESS remains negative. The ONI-ridge vs SSL gap is comparable to SSL seed noise at some leads, but the "
        "paired year-bootstrap still rejects SSL > ridge. High SSL seed variance is itself a reason not to deploy it.",
        align="justify",
    )
    add_p(doc, "8.7 Interpretation", size=12, bold=True, space_after=4)
    add_p(
        doc,
        "Two statements are both true. First, ONI is a real monsoon predictor for this west-coast SPI-3 strip, "
        "which is why ridge beat the DL heads on the monsoon subset. Second, ONI ridge is not the best possible "
        "rainfall model: IOD adds explained variance, and May anomaly maps still correlate with SPI residuals after "
        "ONI. The SSL-CNN + 6-month LSTM failed as implemented (frozen encoder, non-persistent fields, small n), "
        "not because the maps contain nothing. Next methods should be multi-index statistical models and/or a "
        "redesign (short history, monsoon-only training, fine-tuning), not a claim that deep learning is solved or that ONI is universal.",
        align="justify",
    )


def chapter_conclusion(doc):
    heading(doc, "9. Conclusion", 1)
    add_p(
        doc,
        "A leakage-controlled Phase-1 pipeline was built and run on real CHIRPS v3 monthly GeoTIFFs (clipped to "
        "India) and NOAA ONI in Google Colab. Seven models were compared for 1–3 month west-coast SPI-3 forecasts "
        "over test years 2012–2026, with year-block bootstrap uncertainty.",
        align="justify",
    )
    add_p(
        doc,
        "On this task, ONI ridge is the only model with clear positive monsoon MSESS (about 0.16 at lead 1). "
        "Year-round skill is near climatology. SSL-CNN does not beat ONI ridge, does not beat climatology on the "
        "pooled set, and is not promoted under the pre-registered decision rule. EDA shows leftover spatial signal "
        "after ONI, so the honest conclusion is method failure plus a strong index baseline, not “maps are useless”.",
        align="justify",
    )
    add_p(
        doc,
        "Recommended next work: monsoon-only targets, ONI+IOD (and other indices) as the statistical floor, and "
        "a shorter-history or fine-tuned encoder if DL is retried. El Niño-conditioned flood/drought labels are "
        "not ready: skill in that subset is still absent, and 2009 shows that all-India drought is not west-coast SPI.",
        align="justify",
    )


def chapter_refs(doc):
    heading(doc, "10. References", 1)
    refs = [
        "C. Funk et al., “The climate hazards infrared precipitation with stations—a new environmental record for monitoring extremes,” Scientific Data, vol. 2, 150066, 2015.",
        "T. B. McKee, N. J. Doesken and J. Kleist, “The relationship of drought frequency and duration to time scales,” 8th Conf. on Applied Climatology, AMS, 1993.",
        "NOAA Climate Prediction Center, “Oceanic Niño Index (ONI),” https://www.cpc.ncep.noaa.gov/ (accessed 2026).",
        "Climate Hazards Center, UC Santa Barbara, “CHIRPS v3.0 monthly,” https://data.chc.ucsb.edu/products/CHIRPS/ (accessed 2026).",
        "WMO, Standardized Precipitation Index User Guide, WMO-No. 1090, 2012.",
        "D. S. Wilks, Statistical Methods in the Atmospheric Sciences, 4th ed., Elsevier, 2019.",
        "Y. G. Ham, J. H. Kim and J. J. Luo, “Deep learning for multi-year ENSO forecasts,” Nature, vol. 573, pp. 568–572, 2019.",
        "K. He et al., “Masked autoencoders are scalable vision learners,” Proc. IEEE/CVF CVPR, 2022.",
        "K. K. Kumar, B. Rajagopalan and M. A. Cane, “On the weakening relationship between the Indian monsoon and ENSO,” Science, vol. 284, pp. 2156–2159, 1999.",
        "S. Gadgil, “The Indian monsoon and its variability,” Annual Review of Earth and Planetary Sciences, vol. 31, pp. 429–467, 2003.",
        "H. van den Dool, Empirical Methods in Short-Term Climate Prediction, Oxford University Press, 2007.",
        "S. Hochreiter and J. Schmidhuber, “Long short-term memory,” Neural Computation, vol. 9, no. 8, pp. 1735–1780, 1997.",
        "TensorFlow Developers, “TensorFlow,” v2.21, 2026.",
        "N. H. Saji, B. N. Goswami, P. N. Vinayachandran and T. Yamagata, “A dipole mode in the tropical Indian Ocean,” Nature, vol. 401, pp. 360–363, 1999.",
        "Project artefact: chirps_oni_full_pipeline.ipynb, outputs/phase1/*.csv and outputs/eda/, KJSIT PBL 2026-27.",
    ]
    for i, r in enumerate(refs, 1):
        p = add_p(doc, f"[{i}]  {r}", align="justify", space_after=6, size=11)
        p.paragraph_format.left_indent = Cm(1.0)
        p.paragraph_format.first_line_indent = Cm(-1.0)


def build_full_report():
    doc = Document()
    configure_doc(doc)
    cover_page(doc)
    certificate_page(doc)
    toc_page(doc)
    chapter_intro(doc)
    chapter_aim(doc)
    chapter_lit(doc)
    chapter_social(doc)
    chapter_design(doc)
    chapter_flow(doc)
    chapter_impl(doc)
    chapter_results(doc)
    chapter_conclusion(doc)
    chapter_refs(doc)
    path = OUT / "PBL_Minor_Project_Report.docx"
    doc.save(path)
    return path


def main():
    OUT.mkdir(exist_ok=True)
    p1 = build_two_page()
    p2 = build_full_report()
    print(p1)
    print(p2)


if __name__ == "__main__":
    main()
