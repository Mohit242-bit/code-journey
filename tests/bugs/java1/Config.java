// crash
import java.util.*;
public class Config {
  static Map<String, String> read(String text) {
    Map<String, String> out = new HashMap<>();
    for (String line : text.split("\n")) {
      int at = line.indexOf('=');
      if (at > 0) out.put(line.substring(0, at), line.substring(at + 1));
    }
    return out;
  }
  static class Server {
    String host; int port;
    Server(Map<String, String> c) { host = c.get("host"); port = Integer.parseInt(c.get("port")); }
  }
  public static void main(String[] args) {
    String text = "host=localhost\n# the door\nprt=8080\n"; // CAUSE
    Server s = new Server(read(text));
    System.out.println(s.host + ":" + s.port);
  }
}
