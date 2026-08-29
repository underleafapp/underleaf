from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


OUT = "SentinelDSL_Review_1_Report.docx"

NAVY = "0B2545"
BLUE = "2E74B5"
MID_BLUE = "1F4D78"
MUTED = "5B6573"
LIGHT_BLUE = "E8EEF5"
LIGHT_GRAY = "F2F4F7"
WHITE = "FFFFFF"


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=100, start=120, bottom=100, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{margin}"))
        if node is None:
            node = OxmlElement(f"w:{margin}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_geometry(table, widths_dxa):
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(sum(widths_dxa)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), "120")
    tbl_ind.set(qn("w:type"), "dxa")
    grid = tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths_dxa:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for idx, cell in enumerate(row.cells):
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(widths_dxa[idx]))
            tc_w.set(qn("w:type"), "dxa")
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_margins(cell)


def mark_header_row(row):
    tr_pr = row._tr.get_or_add_trPr()
    header = OxmlElement("w:tblHeader")
    header.set(qn("w:val"), "true")
    tr_pr.append(header)


def set_cell_border(cell, color="D6DEE8", size="6"):
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = f"w:{edge}"
        element = borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def set_run_font(run, name="Aptos", size=11, color="222222", bold=None, italic=None):
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_para(p, before=0, after=6, line=1.10, alignment=WD_ALIGN_PARAGRAPH.LEFT):
    fmt = p.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = line
    p.alignment = alignment


def add_text(doc, text, style="Normal", before=0, after=6, line=1.10, alignment=WD_ALIGN_PARAGRAPH.LEFT):
    p = doc.add_paragraph(style=style)
    set_para(p, before, after, line, alignment)
    r = p.add_run(text)
    if style == "Normal":
        set_run_font(r)
    return p


def add_rich_paragraph(doc, parts, style="Normal", before=0, after=6, line=1.10):
    p = doc.add_paragraph(style=style)
    set_para(p, before, after, line)
    for text, kwargs in parts:
        r = p.add_run(text)
        set_run_font(r, **kwargs)
    return p


def add_bullet(doc, text, level=0):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.left_indent = Inches(0.5 + level * 0.25)
    p.paragraph_format.first_line_indent = Inches(-0.25)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(5)
    p.paragraph_format.line_spacing = 1.10
    r = p.add_run(text)
    set_run_font(r)
    return p


def add_numbered(doc, text):
    p = doc.add_paragraph(style="List Number")
    p.paragraph_format.left_indent = Inches(0.5)
    p.paragraph_format.first_line_indent = Inches(-0.25)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(5)
    p.paragraph_format.line_spacing = 1.10
    r = p.add_run(text)
    set_run_font(r)
    return p


def add_callout(doc, label, text, fill=LIGHT_BLUE):
    table = doc.add_table(rows=1, cols=1)
    set_table_geometry(table, [9360])
    cell = table.cell(0, 0)
    set_cell_shading(cell, fill)
    set_cell_border(cell, color="C8D5E4", size="8")
    p = cell.paragraphs[0]
    set_para(p, before=0, after=0, line=1.10)
    r = p.add_run(label + "  ")
    set_run_font(r, size=10.5, color=NAVY, bold=True)
    r = p.add_run(text)
    set_run_font(r, size=10.5, color="263746")
    doc.add_paragraph().paragraph_format.space_after = Pt(1)


def add_heading(doc, text, level=1):
    p = doc.add_paragraph(style=f"Heading {level}")
    r = p.add_run(text)
    set_run_font(r, size={1: 16, 2: 13, 3: 12}[level], color={1: BLUE, 2: BLUE, 3: MID_BLUE}[level], bold=True)
    return p


def add_footer(section):
    footer = section.footer
    p = footer.paragraphs[0]
    set_para(p, before=0, after=0, line=1.0, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("SentinelDSL • Review 1 Project Report  |  ")
    set_run_font(r, size=9, color=MUTED)
    field_begin = OxmlElement("w:fldChar")
    field_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    field_end = OxmlElement("w:fldChar")
    field_end.set(qn("w:fldCharType"), "end")
    r._r.append(field_begin)
    r._r.append(instr)
    r._r.append(field_end)


def configure_styles(doc):
    section = doc.sections[0]
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    add_footer(section)

    normal = doc.styles["Normal"]
    normal.font.name = "Aptos"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Aptos")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos")
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor.from_string("222222")
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10

    for name, size, color, before, after in [
        ("Heading 1", 16, BLUE, 16, 8),
        ("Heading 2", 13, BLUE, 12, 6),
        ("Heading 3", 12, MID_BLUE, 8, 4),
    ]:
        style = doc.styles[name]
        style.font.name = "Aptos Display"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Aptos Display")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos Display")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string(color)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    for name in ("List Bullet", "List Number"):
        style = doc.styles[name]
        style.font.name = "Aptos"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Aptos")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos")
        style.font.size = Pt(11)
        style.paragraph_format.space_after = Pt(5)
        style.paragraph_format.line_spacing = 1.10


def cover_page(doc):
    for _ in range(2):
        doc.add_paragraph().paragraph_format.space_after = Pt(12)

    p = doc.add_paragraph()
    set_para(p, after=10, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("THEORY OF COMPUTATION PROJECT")
    set_run_font(r, name="Aptos Display", size=13, color=BLUE, bold=True)

    p = doc.add_paragraph()
    set_para(p, after=10, line=1.0, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("REVIEW 1 REPORT")
    set_run_font(r, name="Aptos Display", size=12, color=MUTED, bold=True)

    p = doc.add_paragraph()
    set_para(p, before=30, after=14, line=1.05, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("SentinelDSL")
    set_run_font(r, name="Aptos Display", size=30, color=NAVY, bold=True)

    p = doc.add_paragraph()
    set_para(p, after=34, line=1.10, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("A Decidable Policy Language and Compiler\nfor Request Validation Firewall")
    set_run_font(r, name="Aptos", size=15, color=MID_BLUE)

    p = doc.add_paragraph()
    set_para(p, before=18, after=5, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("Submitted by")
    set_run_font(r, size=11, color=MUTED, bold=True)

    p = doc.add_paragraph()
    set_para(p, after=4, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("Ayush Pandey")
    set_run_font(r, name="Aptos Display", size=16, color=NAVY, bold=True)

    p = doc.add_paragraph()
    set_para(p, after=30, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("Registration No.: 24BIT0394")
    set_run_font(r, size=11, color="333333")

    line = doc.add_paragraph()
    set_para(line, before=10, after=16, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    p_pr = line._p.get_or_add_pPr()
    p_bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "12")
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), BLUE)
    p_bdr.append(bottom)
    p_pr.append(p_bdr)

    p = doc.add_paragraph()
    set_para(p, before=18, after=2, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("Project Status")
    set_run_font(r, size=10, color=MUTED, bold=True)
    p = doc.add_paragraph()
    set_para(p, after=2, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("Proposed system — Review 1 scope")
    set_run_font(r, size=11, color="333333")
    p = doc.add_paragraph()
    set_para(p, after=0, alignment=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run("Academic Project Report")
    set_run_font(r, size=10.5, color=MUTED, italic=True)

    doc.add_page_break()


def main():
    doc = Document()
    configure_styles(doc)
    cover_page(doc)

    add_heading(doc, "1. Project Title", 1)
    add_text(doc, "SentinelDSL: A Decidable Policy Language and Compiler for Request Validation Firewall")

    add_heading(doc, "2. Team Members List", 1)
    add_text(doc, "The project is currently registered with the following team member:", after=8)
    table = doc.add_table(rows=1, cols=2)
    set_table_geometry(table, [2700, 6660])
    headers = ["Registration Number", "Student Name"]
    for i, text in enumerate(headers):
        cell = table.cell(0, i)
        set_cell_shading(cell, LIGHT_BLUE)
        set_cell_border(cell)
        p = cell.paragraphs[0]
        set_para(p, after=0, alignment=WD_ALIGN_PARAGRAPH.LEFT)
        r = p.add_run(text)
        set_run_font(r, size=10.5, color=NAVY, bold=True)
    mark_header_row(table.rows[0])
    row = table.add_row()
    set_table_geometry(table, [2700, 6660])
    values = ["24BIT0394", "Ayush Pandey"]
    for i, text in enumerate(values):
        cell = row.cells[i]
        set_cell_border(cell)
        p = cell.paragraphs[0]
        set_para(p, after=0)
        r = p.add_run(text)
        set_run_font(r, size=10.5)

    add_heading(doc, "3. Aim of the Project", 1)
    add_text(
        doc,
        "The aim of SentinelDSL is to design and implement a domain-specific language (DSL) for writing API access-control and request-validation policies. The proposed system will cover a complete compiler pipeline consisting of lexical analysis, syntax analysis, semantic checking, and policy execution. The language will be deliberately restricted and non-Turing-complete so that policies are guaranteed to terminate and their evaluation remains decidable. Through this design, the project will demonstrate practical applications of finite automata, context-free grammars, pushdown automata, and Turing-machine theory in cybersecurity and software engineering.",
        after=8,
        line=1.15,
    )
    add_callout(
        doc,
        "Review 1 focus",
        "Establish the language design, formal grammar, automata representations, lexer, and initial parser/AST structure. Implementation claims beyond this scope are intentionally left for the final review.",
    )

    add_heading(doc, "4. Modules Description", 1)
    add_heading(doc, "4.1 Planned compiler and policy modules", 2)
    for item in [
        "Policy language design: define the vocabulary, policy statements, request fields, operators, and rule-composition model.",
        "Lexical analyzer: convert policy text into tokens such as keywords, identifiers, literals, operators, and delimiters.",
        "Parser and abstract syntax tree: validate the policy structure using a formal grammar and construct an AST for later stages.",
        "Semantic analyzer: check types, field compatibility, valid operators, rule references, and policy constraints before execution.",
        "Policy execution engine: evaluate a validated policy against an incoming API request and return an allow, deny, or validation result.",
        "API middleware integration: connect the execution engine to a sample REST API so that requests can be filtered using SentinelDSL policies.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "4.2 Review 1 work plan", 2)
    for item in [
        "Study existing policy languages and firewall rule systems.",
        "Design the syntax and grammar of SentinelDSL.",
        "Implement the lexer/tokenizer.",
        "Develop the parser and initial AST representation.",
        "Prepare DFA, NFA, CFG, and PDA representations related to the language.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "4.3 Final review work plan", 2)
    for item in [
        "Complete semantic analysis and type checking.",
        "Develop the policy execution engine and REST API middleware integration.",
        "Create example policies and demonstrate request filtering.",
        "Evaluate correctness, performance, termination guarantees, and explainability.",
        "Complete documentation, testing, recorded demonstration, and presentation materials.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "5. Related TOC and Computer Architecture Topics", 1)
    add_text(doc, "The following topics are directly connected to the proposed design and will be highlighted in the project demonstration:")
    topic_table = doc.add_table(rows=1, cols=3)
    set_table_geometry(topic_table, [2700, 2700, 3960])
    for i, text in enumerate(["Topic", "Project Mapping", "Expected Demonstration"]):
        cell = topic_table.cell(0, i)
        set_cell_shading(cell, LIGHT_BLUE)
        set_cell_border(cell)
        p = cell.paragraphs[0]
        set_para(p, after=0)
        r = p.add_run(text)
        set_run_font(r, size=10.5, color=NAVY, bold=True)
    mark_header_row(topic_table.rows[0])
    rows = [
        ("Finite automata", "DFA/NFA for token patterns", "Show how valid lexical forms are recognized."),
        ("Regular languages", "Keywords, identifiers, literals, operators", "Relate token classes to regular expressions."),
        ("Context-free grammar", "Syntax of policies and expressions", "Present the grammar and sample derivations."),
        ("Pushdown automata", "Stack-based parsing intuition", "Explain how nested policy structure is handled."),
        ("Decidability and termination", "Restricted policy language", "Argue that policy evaluation terminates."),
        ("Turing-machine theory", "Non-Turing-complete boundary", "Explain why unrestricted loops are excluded."),
        ("Compiler organization", "Lex → parse → check → execute", "Connect formal stages to the implementation pipeline."),
        ("Computer Architecture linkage", "Request/policy state through a staged execution path", "Describe the data flow and runtime state model; architecture is supporting context, not the primary focus."),
    ]
    for row_values in rows:
        row = topic_table.add_row()
        set_table_geometry(topic_table, [2700, 2700, 3960])
        for i, text in enumerate(row_values):
            cell = row.cells[i]
            set_cell_border(cell)
            p = cell.paragraphs[0]
            set_para(p, after=0, line=1.05)
            r = p.add_run(text)
            set_run_font(r, size=10.0, color="222222", bold=(i == 0))

    add_heading(doc, "6. Important Features and Highlights", 1)
    for item in [
        "Purpose-built policy syntax for API access control and request validation.",
        "Non-Turing-complete design intended to provide guaranteed termination and decidable policy evaluation.",
        "End-to-end compiler pipeline from source policy text to executable validation behavior.",
        "Formal mapping of compiler stages to Theory of Computation concepts.",
        "Readable policy results that can explain why a request was allowed, denied, or rejected as invalid.",
        "Potential for middleware integration with REST APIs and future security dashboards.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "7. Coding and Demonstration Evidence", 1)
    add_text(
        doc,
        "This Review 1 report intentionally does not include source code, a GitHub repository link, a recorded video link, or run-mode screenshots because the project is still at the design and initial development stage. These items will be added to the final review document after the implementation and demonstration are complete.",
        after=8,
    )

    add_heading(doc, "8. Advantages", 1)
    for item in [
        "Predictable execution: restricted policies reduce the risk of non-terminating rules.",
        "Improved safety: semantic validation can detect invalid or contradictory policies before deployment.",
        "Readable security rules: policies can be expressed in a domain-specific form rather than embedded in application code.",
        "Formal foundation: automata, grammar, and decidability concepts provide a clear basis for analysis and explanation.",
        "Reusable middleware: the same policy can be applied to multiple API endpoints or services.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "9. Drawbacks and Possible Future Measures", 1)
    add_heading(doc, "9.1 Current or expected drawbacks", 2)
    for item in [
        "The restricted language may not express every advanced authorization scenario supported by general-purpose policy engines.",
        "A new DSL introduces a learning curve for developers and administrators.",
        "The compiler and middleware add an additional validation step to request processing.",
        "Correctness depends on carefully defining policy precedence, conflict handling, and the request data model.",
    ]:
        add_bullet(doc, item)
    add_heading(doc, "9.2 Measures planned for future versions", 2)
    for item in [
        "Provide clear documentation, examples, diagnostics, and editor assistance.",
        "Add static analysis for unreachable, conflicting, or redundant rules.",
        "Benchmark policy evaluation and introduce caching for compiled policies.",
        "Define explicit security defaults, versioned language features, and a safe migration process.",
        "Use property-based and negative testing to validate termination and rejection behavior.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "10. Societal Usage and End-User Perspective", 1)
    add_text(
        doc,
        "SentinelDSL can improve the security and reliability of web applications by giving organizations a safe and predictable way to define access-control and request-validation policies. For end users, this may reduce exposure to unauthorized access, malformed requests, and inconsistent security behavior across services. Since the policies are intended to terminate, the system can also reduce the risk that a badly designed rule affects service availability. The project further demonstrates how formal methods can be applied to practical cybersecurity problems, encouraging the development of verifiable and responsible software systems.",
        after=8,
        line=1.15,
    )

    add_heading(doc, "11. Future Work", 1)
    for item in [
        "Complete the semantic analyzer, type system, and execution engine.",
        "Integrate the language with a sample REST API and add policy hot-reload support.",
        "Develop a policy editor or lightweight dashboard with syntax highlighting and diagnostics.",
        "Add policy testing, explainability traces, audit logging, and performance benchmarks.",
        "Study policy equivalence, conflict detection, and formal verification opportunities.",
        "Evaluate the language against representative API security scenarios and compare it with existing approaches.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "12. Conclusion", 1)
    add_text(
        doc,
        "SentinelDSL is proposed as a domain-specific language and compiler for API request validation and access control. Its central design decision—remaining deliberately non-Turing-complete—creates a meaningful connection between practical security engineering and Theory of Computation. Review 1 will establish the formal language foundation through tokenization, grammar, automata representations, parsing, and AST design. The final review will extend this foundation into semantic analysis, policy execution, API middleware integration, and evaluation. At this stage, the project provides a clear and feasible plan for demonstrating how formal models can support safer and more explainable security policies.",
        after=8,
        line=1.15,
    )

    add_callout(
        doc,
        "Submission note",
        "The report intentionally omits code, repository/video links, and screenshots until the implementation is available for final review evidence.",
        fill=LIGHT_GRAY,
    )

    doc.save(OUT)


if __name__ == "__main__":
    main()
