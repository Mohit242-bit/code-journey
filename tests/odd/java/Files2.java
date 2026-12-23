import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.stream.*;

class Files2 implements Serializable {
  int kept = 3; transient int lost = 4; String s = "ser";
  public static void main(String[] args) throws Exception {
    Path dir = Files.createTempDirectory("odd"), f = dir.resolve("a.txt");
    Files.writeString(f, "one\ntwo\nthree\n"); try (BufferedWriter w = new BufferedWriter(new FileWriter(f.toFile(), true))) { w.write("four"); w.newLine(); }
    try (Stream<String> lines = Files.lines(f)) { System.out.println(lines.filter(l -> l.length() > 3).collect(Collectors.toList())); } System.out.println(Files.readAllLines(f).size() + " " + Files.size(f) + " " + f.getFileName());
    try (Scanner sc = new Scanner(f)) { int k = 0; while (sc.hasNextLine()) { k++; sc.nextLine(); } System.out.println(k); }
    ByteArrayOutputStream bytes = new ByteArrayOutputStream(); try (ObjectOutputStream o = new ObjectOutputStream(bytes)) { o.writeObject(new Files2()); } Files2 back = (Files2) new ObjectInputStream(new ByteArrayInputStream(bytes.toByteArray())).readObject(); System.out.println(back.kept + " " + back.lost + back.s);
    Properties p = new Properties(); p.load(new StringReader("a=1\nb = two")); System.out.println(p.getProperty("b") + p.getProperty("c", "none")); try { new FileReader(new File(dir.toFile(), "no.txt")); } catch (FileNotFoundException e) { System.out.println("not there"); }
    Files.delete(f); Files.delete(dir); System.out.println(Files.exists(f)); LocalDate d = LocalDate.of(2024, 2, 28).plusDays(2); System.out.println(d + " " + d.getDayOfWeek() + " " + Duration.ofMinutes(135) + Period.between(LocalDate.of(2020, 1, 1), d)); System.out.println(LocalDateTime.of(2024, 1, 2, 3, 4).format(java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy HH:mm")));
  }
}
