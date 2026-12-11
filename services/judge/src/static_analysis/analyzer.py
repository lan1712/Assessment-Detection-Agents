"""Tree-sitter static analysis PoC.

Submitted source code is parsed only, never executed.
"""

from tree_sitter import Language, Parser

import tree_sitter_cpp
import tree_sitter_python


SUPPORTED_LANGUAGES = {
    "cpp": Language(tree_sitter_cpp.language()),
    "python": Language(tree_sitter_python.language()),
}


def create_parser(language: str) -> Parser:
    """Create a parser for a supported language."""
    if language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"Unsupported language: {language}")

    return Parser(SUPPORTED_LANGUAGES[language])


def count_loc(source: str) -> int:
    """Count physical nonblank lines, including comments."""
    if not isinstance(source, str):
        raise ValueError("source must be a string")

    return sum(
        1 for line in source.splitlines()
        if line.strip()
    )


def walk_ast(root):
    """Iterate over all AST nodes without recursion."""
    stack = [root]

    while stack:
        node = stack.pop()
        yield node
        stack.extend(reversed(node.children))


def count_functions(root) -> int:
    """Count function definitions in a syntax tree."""
    return sum(
        1 for node in walk_ast(root)
        if node.type == "function_definition"
    )


LOOP_NODE_TYPES = {
    "for_statement",
    "while_statement",
    "do_statement",
    "for_range_loop",
}


FUNCTION_SCOPE_TYPES = {
    "function_definition",
    "lambda_expression",
    "lambda",
}


def max_loop_depth(root) -> int:
    """Calculate maximum nested loop depth in a syntax tree."""
    maximum = 0
    stack = [(root, 0)]

    while stack:
        node, depth = stack.pop()

        if node.type in FUNCTION_SCOPE_TYPES:
            depth = 0

        if node.type in LOOP_NODE_TYPES:
            depth += 1

        maximum = max(maximum, depth)

        for child in reversed(node.children):
            stack.append((child, depth))

    return maximum


MAX_SOURCE_BYTES = 256 * 1024
MAX_DIAGNOSTICS = 100


def collect_diagnostics(root) -> tuple[list, bool]:
    """Collect bounded syntax diagnostics from an AST."""
    diagnostics = []
    truncated = False

    for node in walk_ast(root):
        if node.type != "ERROR" and not node.is_missing:
            continue

        if len(diagnostics) >= MAX_DIAGNOSTICS:
            truncated = True
            break

        point = node.start_point

        diagnostics.append({
            "kind": (
                "MISSING"
                if node.is_missing
                else "SYNTAX_ERROR"
            ),
            "node_type": node.type,
            "line": point.row + 1,
            "column": point.column + 1,
        })

    return diagnostics, truncated


def analyze_source(source: str, language: str) -> dict:
    """Analyze source without compiling or executing it."""
    if not isinstance(source, str):
        raise ValueError("source must be a string")

    if language not in SUPPORTED_LANGUAGES:
        raise ValueError("Unsupported language")

    source_bytes = source.encode("utf-8")

    if len(source_bytes) > MAX_SOURCE_BYTES:
        raise ValueError("Source exceeds maximum size")

    parser = create_parser(language)
    tree = parser.parse(source_bytes)
    root = tree.root_node

    has_error = bool(root.has_error)

    diagnostics, truncated = collect_diagnostics(root)

    return {
        "language": language,
        "status": "PARTIAL" if has_error else "OK",
        "metrics": {
            "loc": count_loc(source),
            "function_count": (
                None if has_error else count_functions(root)
            ),
            "max_loop_depth": (
                None if has_error else max_loop_depth(root)
            ),
        },
        "diagnostics": diagnostics,
        "diagnostics_truncated": truncated,
    }
