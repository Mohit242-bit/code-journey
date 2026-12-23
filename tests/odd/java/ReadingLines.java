import java.io.*;
import java.util.*;

class ReadingLines {
  public static void main(String[] args) throws IOException {
    BufferedReader r = new BufferedReader(new InputStreamReader(System.in));
    int n = Integer.parseInt(r.readLine().trim());
    long sum = 0; String line; List<int[]> rows = new ArrayList<>();
    while (n-- > 0 && (line = r.readLine()) != null) { StringTokenizer t = new StringTokenizer(line); int[] row = new int[t.countTokens()]; for (int i = 0; t.hasMoreTokens(); i++) sum += row[i] = Integer.parseInt(t.nextToken()); rows.add(row); }
    System.out.println(sum + " " + rows.size() + rows.get(1)[1]); int c; StringBuilder b = new StringBuilder(); while ((c = r.read()) != -1) if (c != '\n') b.append((char) c); System.out.println(b.reverse());
    PrintWriter out = new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out))); out.printf("%d%s", 5, "\n"); out.println("buffered"); out.flush(); System.out.write('x'); System.out.write('\n'); System.out.flush(); System.out.append("app").append('c').println();
  }
}
