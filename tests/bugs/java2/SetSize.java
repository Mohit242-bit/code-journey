// OUT "2"
import java.util.*;
public class SetSize {
  static class Tag {
    final String word;
    Tag(String w) { word = w; }
    public boolean equals(Object o) { return o instanceof Tag t && t.word.equals(word); } // CAUSE
  }
  public static void main(String[] args) {
    Set<Tag> tags = new HashSet<>();
    tags.add(new Tag("red"));
    tags.add(new Tag("blue"));
    tags.add(new Tag("red"));
    System.out.println(tags.size());
  }
}
