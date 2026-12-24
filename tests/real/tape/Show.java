// Uses the library javaparser (its files are copied beside this one)
import com.github.javaparser.JavaParser;
import com.github.javaparser.ast.CompilationUnit;
import com.github.javaparser.ast.Node;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.comments.Comment;
import java.io.StringReader;

public class Show {
    public static void main(String[] args) throws Exception {
        String text = "package shop;\n\nimport java.util.List;\n\n/** All prices */\npublic class Till<T> {\n"
            + "  // how many\n  private int count = 0, max[] = {1, 2, 3};\n\n"
            + "  /* adds one */\n  public static int add(final int a, String... names) throws java.io.IOException {\n"
            + "    int sum = a * (2 + 3); // here\n    if (sum > 3) return sum; else sum++;\n"
            + "    for (int i = 0, k = 9; i < k; i++, k--) { sum += i; }\n"
            + "    switch (sum) {\n      case 1:\n        sum = 2;\n        break;\n      default:\n        sum = 3;\n    }\n"
            + "    try { run(\"a\", 'b'); } catch (RuntimeException e) { sum = -1; } finally { stop(); }\n"
            + "    return sum;\n    // the end\n  }\n\n  int[][] grid;\n  abstract void later();\n}\n";
        CompilationUnit unit = JavaParser.parse(new StringReader(text), true);
        System.out.println(unit);
        for (Comment c : unit.getAllContainedComments())
            System.out.println(c.getBegin() + " to " + c.getEnd() + " " + c.getContent().trim() + " -> " + (c.getCommentedNode() == null ? "nobody" : c.getCommentedNode().getClass().getSimpleName()));
        for (MethodDeclaration m : unit.getNodesByType(MethodDeclaration.class))
            System.out.println(m.getDeclarationAsString(true, true) + " at " + m.getBegin());
        Node copy = (Node) unit.clone();
        System.out.println(copy.equals(unit) + " " + copy.toString().length());
    }
}
