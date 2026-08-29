from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, PageBreak,
    Table, TableStyle, KeepTogether, ListFlowable, ListItem, HRFlowable
)
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics


OUT = "output/pdf/SentinelDSL_Review_1_Report.pdf"
NAVY = colors.HexColor("#0B2545")
BLUE = colors.HexColor("#1F5F98")
MUTED = colors.HexColor("#5B6573")
LIGHT_BLUE = colors.HexColor("#EAF2F8")
RULE = colors.HexColor("#C8D5E4")
TEXT = colors.HexColor("#222222")


def p(text, style):
    return Paragraph(text, style)


class NumberedCanvas:
    def __init__(self, canvas, doc):
        self.canvas = canvas
        self.doc = doc


def draw_page(canvas, doc):
    canvas.saveState()
    if doc.page > 1:
        canvas.setStrokeColor(RULE)
        canvas.setLineWidth(0.35)
        canvas.line(doc.leftMargin, A4[1] - 0.58 * inch, A4[0] - doc.rightMargin, A4[1] - 0.58 * inch)
        canvas.setFont("Helvetica", 8.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(doc.leftMargin, A4[1] - 0.45 * inch, "SentinelDSL")
        canvas.drawRightString(A4[0] - doc.rightMargin, A4[1] - 0.45 * inch, "Review 1 Report")
        canvas.drawCentredString(A4[0] / 2, 0.42 * inch, f"Page {doc.page}")
    canvas.restoreState()


def bullet_list(items, styles):
    return ListFlowable(
        [ListItem(p(item, styles["body"]), leftIndent=12) for item in items],
        bulletType="bullet", start="circle", leftIndent=18, bulletFontName="Helvetica",
        bulletFontSize=7, bulletOffsetY=2, spaceAfter=4,
    )


def build():
    doc = BaseDocTemplate(
        OUT, pagesize=A4, leftMargin=0.85 * inch, rightMargin=0.85 * inch,
        topMargin=0.78 * inch, bottomMargin=0.72 * inch,
        title="SentinelDSL Review 1 Report", author="Ayush Pandey",
    )
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="normal")
    doc.addPageTemplates([PageTemplate(id="main", frames=frame, onPage=draw_page)])

    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle("cover_kicker", fontName="Helvetica-Bold", fontSize=12, leading=15, textColor=BLUE, alignment=TA_CENTER, spaceAfter=8))
    styles.add(ParagraphStyle("cover_small", fontName="Helvetica", fontSize=12, leading=16, textColor=MUTED, alignment=TA_CENTER))
    styles.add(ParagraphStyle("cover_title", fontName="Helvetica-Bold", fontSize=31, leading=36, textColor=NAVY, alignment=TA_CENTER, spaceAfter=12))
    styles.add(ParagraphStyle("cover_subtitle", fontName="Helvetica", fontSize=16, leading=21, textColor=BLUE, alignment=TA_CENTER, spaceAfter=22))
    styles.add(ParagraphStyle("h1x", fontName="Helvetica-Bold", fontSize=17, leading=21, textColor=BLUE, spaceBefore=16, spaceAfter=8, keepWithNext=True))
    styles.add(ParagraphStyle("h2x", fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=BLUE, spaceBefore=11, spaceAfter=5, keepWithNext=True))
    styles.add(ParagraphStyle("body", fontName="Helvetica", fontSize=10.7, leading=15, textColor=TEXT, spaceAfter=6))
    styles.add(ParagraphStyle("body_small", fontName="Helvetica", fontSize=9.3, leading=12, textColor=TEXT, spaceAfter=3))
    styles.add(ParagraphStyle("note", fontName="Helvetica", fontSize=10, leading=14, textColor=NAVY, backColor=LIGHT_BLUE, borderColor=RULE, borderWidth=0.6, borderPadding=8, spaceBefore=4, spaceAfter=10))
    styles.add(ParagraphStyle("table_head", fontName="Helvetica-Bold", fontSize=9.2, leading=11, textColor=NAVY))
    styles.add(ParagraphStyle("table_body", fontName="Helvetica", fontSize=8.8, leading=11, textColor=TEXT))
    styles.add(ParagraphStyle("table_body_bold", fontName="Helvetica-Bold", fontSize=8.8, leading=11, textColor=TEXT))
    styles.add(ParagraphStyle("small_center", fontName="Helvetica", fontSize=8.5, leading=11, textColor=MUTED, alignment=TA_CENTER))

    story = []
    story += [Spacer(1, 0.55 * inch), p("THEORY OF COMPUTATION PROJECT", styles["cover_kicker"]), p("REVIEW 1 REPORT", styles["cover_small"]), Spacer(1, 0.55 * inch)]
    story += [p("SentinelDSL", styles["cover_title"]), p("A Decidable Policy Language and Compiler<br/>for Request Validation Firewall", styles["cover_subtitle"])]
    story += [HRFlowable(width="78%", thickness=1.1, color=BLUE, hAlign="CENTER"), Spacer(1, 0.35 * inch)]
    story += [p("Submitted by", styles["cover_small"]), Spacer(1, 0.08 * inch), p("<b>Ayush Pandey</b>", ParagraphStyle("cover_name", parent=styles["cover_title"], fontSize=18, leading=22, spaceAfter=5)), p("Registration No.: 24BIT0394", styles["cover_small"]), Spacer(1, 1.0 * inch)]
    story += [p("Academic Project Report", styles["cover_small"]), p("Proposed system - Review 1 submission", styles["small_center"]), PageBreak()]

    def heading(n, text):
        story.append(p(f"{n}. {text}", styles["h1x"]))

    heading(1, "Title of the Project")
    story.append(p("<b>SentinelDSL: A Decidable Policy Language and Compiler for Request Validation Firewall</b>", styles["body"]))

    heading(2, "Team Members List")
    story.append(Table([[p("<b>Registration Number</b>", styles["table_head"]), p("<b>Student Name</b>", styles["table_head"])], [p("24BIT0394", styles["table_body"]), p("Ayush Pandey", styles["table_body"])]], colWidths=[2.1 * inch, 4.6 * inch], style=TableStyle([("BACKGROUND", (0, 0), (-1, 0), LIGHT_BLUE), ("BOX", (0, 0), (-1, -1), 0.5, RULE), ("INNERGRID", (0, 0), (-1, -1), 0.35, RULE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)])))

    heading(3, "Aim of the Project")
    story.append(p("The aim of SentinelDSL is to design and implement a domain-specific language (DSL) for writing API access-control and request-validation policies. The proposed system will cover a compiler-oriented pipeline consisting of lexical analysis, syntax analysis, semantic checking, and policy execution. The language will be deliberately restricted and non-Turing-complete so that policies are intended to terminate and their evaluation remains decidable. Through this design, the project will demonstrate practical applications of finite automata, formal grammars, pushdown automata, and Turing-machine theory in cybersecurity and software engineering.", styles["body"]))
    story.append(p("<b>Project status:</b> SentinelDSL is currently a proposed system. This Review 1 report describes its design, formal foundations, and planned modules without claiming completed implementation or runtime results.", styles["note"]))

    heading(4, "Modules Description")
    story.append(bullet_list([
        "<b>Policy language design:</b> define keywords, policy statements, request fields, literals, operators, and rule-composition behavior.",
        "<b>Lexical analyzer:</b> convert policy text into tokens such as keywords, identifiers, literals, operators, and delimiters.",
        "<b>Parser and abstract syntax tree:</b> validate policy structure using a formal grammar and construct an AST for later stages.",
        "<b>Semantic analyzer:</b> check types, field compatibility, valid operators, rule references, and policy constraints before execution.",
        "<b>Policy execution engine:</b> evaluate a validated policy against an incoming API request and produce an allow, deny, or validation result.",
        "<b>API middleware integration:</b> connect the execution engine to a sample REST API so that requests can be filtered by SentinelDSL policies.",
        "<b>Diagnostics and explainability:</b> report useful syntax, semantic, and policy-decision messages to developers and administrators.",
    ], styles))

    heading(5, "Related TOC / Computer Architecture Topics in the Work")
    story.append(p("The topic alignment below follows the VIT <b>BITE306L Theory of Computation</b> syllabus, syllabus version 1.0, retrieved from the course curriculum document in Google Drive. The syllabus covers finite automata, regular expressions, context-free grammars, pushdown automata, context-sensitive and unrestricted grammars, Turing machines, and decidability.", styles["body"]))
    story.append(p("TOC curriculum topics used or highlighted", styles["h2x"]))
    story.append(bullet_list([
        "<b>Chomsky hierarchy of languages</b> - regular, context-free, context-sensitive, and unrestricted languages.",
        "<b>Deterministic Finite Automata (DFA)</b> - language and string acceptance, closure properties, minimization, regular and non-regular languages.",
        "<b>Non-deterministic Finite Automata (NFA)</b> - epsilon transitions, DFA-to-NFA conversion, equivalence, and Moore/Mealy machines.",
        "<b>Regular Expressions (RE)</b> - recursive definitions, identities, conversion between RE and finite automata, and the pumping lemma.",
        "<b>Context-Free Grammar (CFG)</b> - derivation, ambiguity, right- and left-linear grammar, simplification, and normal forms.",
        "<b>Pushdown Automata (PDA)</b> - construction and equivalence between PDA and CFG.",
        "<b>Context-sensitive and unrestricted grammars</b> - language classes and linear bounded automata.",
        "<b>Turing Machines and decidability</b> - machine design, decidable languages, recursive and recursively enumerable languages, diagonalization, halting problem, and PCP.",
    ], styles))
    story.append(p("Mapping of syllabus topics to SentinelDSL", styles["h2x"]))
    data = [[p("Syllabus topic", styles["table_head"]), p("SentinelDSL connection", styles["table_head"]), p("Planned evidence", styles["table_head"])]]
    rows = [
        ("DFA / NFA", "Token patterns for keywords, identifiers, literals, and operators.", "Show token recognition and deterministic/non-deterministic descriptions."),
        ("Regular expressions", "Formal description of valid token classes.", "Present representative regular expressions in lexical analysis."),
        ("CFG", "Syntax of policy declarations, conditions, and rule combinations.", "Provide grammar productions and sample derivations."),
        ("PDA", "Stack-based intuition for nested policy structures and parsing.", "Explain how grammar nesting is represented during parsing."),
        ("Decidability", "Restricted policy language with bounded evaluation behavior.", "State restrictions and argue why policy evaluation terminates."),
        ("Turing-machine theory", "Defines the boundary between a restricted DSL and unrestricted computation.", "Explain why arbitrary loops and self-modifying behavior are excluded."),
    ]
    for a, b, c in rows:
        data.append([p(a, styles["table_body_bold"]), p(b, styles["table_body"]), p(c, styles["table_body"])])
    story.append(Table(data, colWidths=[1.3 * inch, 2.25 * inch, 3.15 * inch], repeatRows=1, style=TableStyle([("BACKGROUND", (0, 0), (-1, 0), LIGHT_BLUE), ("BOX", (0, 0), (-1, -1), 0.5, RULE), ("INNERGRID", (0, 0), (-1, -1), 0.35, RULE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6), ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)])))
    story.append(p("<b>Supporting Computer Architecture connection:</b> Computer Architecture is a supporting perspective rather than the primary subject. The connection is the staged data path from policy input to token stream, syntax tree, checked representation, and runtime decision, along with request/policy state stored and processed through explicit stages.", styles["body"]))

    heading(6, "Important Features or Highlights of the Project")
    story.append(bullet_list([
        "Purpose-built policy syntax for API access control and request validation.",
        "Deliberately non-Turing-complete design intended to provide predictable termination and decidable policy evaluation.",
        "End-to-end compiler structure from source policy text to executable validation behavior.",
        "Direct mapping between compiler stages and Theory of Computation concepts.",
        "Readable policy results that can explain why a request was allowed, denied, or rejected as invalid.",
        "Potential middleware reuse across multiple API endpoints and services.",
    ], styles))

    heading(7, "Coding")
    story.append(p("<i>Not applicable at the current proposal stage. This item will be completed after implementation.</i><br/>Source code and the GitHub repository link will be added to the final project document once the implementation is available.", styles["body"]))
    heading(8, "Recorded Video Link")
    story.append(p("<i>Not applicable at the current proposal stage. This item will be completed after implementation.</i><br/>The final submission will contain a hyperlink to a Google Drive recording with access configured as <i>Anyone with the link can access</i>.", styles["body"]))

    heading(9, "Advantages")
    story.append(bullet_list([
        "<b>Predictable execution:</b> restricted policies reduce the risk of non-terminating rules.",
        "<b>Improved safety:</b> semantic validation can detect invalid or contradictory policies before deployment.",
        "<b>Readable security rules:</b> access-control logic is expressed in a domain-specific form rather than being embedded throughout application code.",
        "<b>Formal foundation:</b> automata, grammar, and decidability concepts provide a clear basis for analysis and explanation.",
        "<b>Reusable middleware:</b> the same policy can be applied to multiple API endpoints or services.",
    ], styles))

    heading(10, "Drawback and Possible Measures for the Future")
    story.append(p("Expected drawbacks", styles["h2x"]))
    story.append(bullet_list([
        "The restricted language may not express every advanced authorization scenario supported by general-purpose policy engines.",
        "A new DSL creates a learning curve for developers and administrators.",
        "The compiler and middleware add an additional validation step to request processing.",
        "Correctness depends on clearly defining policy precedence, conflict handling, and the request data model.",
    ], styles))
    story.append(p("Possible measures", styles["h2x"]))
    story.append(bullet_list([
        "Provide clear documentation, examples, diagnostics, and editor assistance.",
        "Add static analysis for unreachable, conflicting, or redundant rules.",
        "Benchmark policy evaluation and introduce caching for compiled policies.",
        "Define explicit security defaults, versioned language features, and a safe migration process.",
        "Use property-based and negative testing to validate termination and rejection behavior.",
    ], styles))

    heading(11, "Screenshot During the RUN Mode")
    story.append(p("<i>Not applicable at the current proposal stage. This item will be completed after implementation.</i><br/>Run-mode screenshots will be included in the final report after the lexer, parser, policy engine, and sample REST API are implemented and tested.", styles["body"]))

    heading(12, "Societal Measure or Usage from the End Users' Side")
    story.append(p("SentinelDSL can improve the security and reliability of web applications by giving organizations a safe and predictable way to define access-control and request-validation policies. For end users, this may reduce exposure to unauthorized access, malformed requests, and inconsistent security behavior across services. Since policies are intended to terminate, the system can also reduce the risk that a badly designed rule affects service availability. The project demonstrates how formal methods can be applied to practical cybersecurity problems, encouraging the development of verifiable and responsible software systems.", styles["body"]))

    heading(13, "Future Work")
    story.append(bullet_list([
        "Complete the semantic analyzer, type system, and policy execution engine.",
        "Integrate SentinelDSL with a sample REST API and add policy reload support.",
        "Develop a policy editor or lightweight dashboard with syntax highlighting and diagnostics.",
        "Add policy testing, explainability traces, audit logging, and performance benchmarks.",
        "Study policy equivalence, conflict detection, and formal verification opportunities.",
        "Evaluate the language against representative API security scenarios and compare it with existing approaches.",
    ], styles))

    heading(14, "Conclusion")
    story.append(p("SentinelDSL is proposed as a domain-specific language and compiler for API request validation and access control. Its central design decision - remaining deliberately non-Turing-complete - creates a meaningful connection between practical security engineering and Theory of Computation. The project uses the BITE306L curriculum topics of automata, regular expressions, grammar, pushdown automata, Turing machines, and decidability as the formal foundation for its design. At this stage, the report provides a focused and feasible project definition without claiming code, runtime evidence, screenshots, or a recorded demonstration that do not yet exist.", styles["body"]))
    story.append(Spacer(1, 0.15 * inch))
    story.append(p("Curriculum reference: <link href='https://drive.google.com/file/d/1QLJFSbDmqHVlt-zeUpNM1-jKzk93fz1L/view' color='#1F5F98'>BITE306L Theory of Computation syllabus, version 1.0</link>.", styles["small_center"]))

    doc.build(story)


if __name__ == "__main__":
    build()
