// Gives the names that the source had, from those that compilers of C++ and Rust write in symbols.
#include "llvm/Demangle/Demangle.h"
#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>

using std::string_view;

namespace {

const size_t RUST_HASH = 20; // "17h", 16 digits and "E"
const size_t LONGEST = 64 * 1024; // some short names stand for megabytes of text, which nobody can read

/// What a compiler adds when it makes a copy or takes a part out of a function, such as `.cold` or `.constprop.0`.
size_t suffixOf(string_view name) {
  size_t end = std::min(name.size(), name.find('@')); // `@GLIBCXX_3.4` is the version of a symbol
  for (size_t at = end; at-- > 0;) {
    if (name[at] == '.') {
      if (at + 1 == end || name[at + 1] == '.') break; // Rust has `..` in the middle of names
      end = at;
    } else if (!isalnum(static_cast<unsigned char>(name[at])) && name[at] != '_') {
      break;
    }
  }
  return end;
}

/// The names of Rust before its own scheme: those of C++, with other letters written as `$LT$` or `$u20$`, and a hash at the end.
bool isOldRust(string_view name) {
  if (name.size() < RUST_HASH || name.back() != 'E') return false;
  string_view hash = name.substr(name.size() - RUST_HASH, RUST_HASH - 1);
  if (hash.substr(0, 3) != "17h") return false;
  for (char letter : hash.substr(3)) if (!isxdigit(static_cast<unsigned char>(letter))) return false;
  return true;
}

std::string readLetters(string_view part) {
  static const struct { string_view text, letter; } LETTERS[] = {
    {"SP", "@"}, {"BP", "*"}, {"RF", "&"}, {"LT", "<"}, {"GT", ">"}, {"LP", "("}, {"RP", ")"}, {"C", ","},
  };
  std::string out;
  if (part.substr(0, 2) == "_$") part.remove_prefix(1);
  while (!part.empty()) {
    if (part.substr(0, 2) == "..") {
      out += "::";
      part.remove_prefix(2);
      continue;
    }
    size_t end = part[0] == '$' ? part.find('$', 1) : string_view::npos;
    if (end == string_view::npos) {
      out += part[0];
      part.remove_prefix(1);
      continue;
    }
    string_view code = part.substr(1, end - 1);
    std::string letter;
    for (auto &known : LETTERS) if (known.text == code) letter = known.letter;
    if (code.size() > 1 && code[0] == 'u') {
      unsigned long value = strtoul(std::string(code.substr(1)).c_str(), nullptr, 16);
      if (value >= 0x20 && value < 0x7f) letter = static_cast<char>(value);
    }
    if (letter.empty()) out.append(part.substr(0, end + 1)); else out += letter;
    part.remove_prefix(end + 1);
  }
  return out;
}

std::string readOldRust(string_view name) {
  string_view rest = name.substr(3, name.size() - 3 - RUST_HASH); // after `_ZN`
  std::string out;
  while (!rest.empty()) {
    size_t size = 0;
    while (!rest.empty() && isdigit(static_cast<unsigned char>(rest[0])) && size <= rest.size()) {
      size = size * 10 + (rest[0] - '0');
      rest.remove_prefix(1);
    }
    if (size == 0 || size > rest.size()) return "";
    if (!out.empty()) out += "::";
    out += readLetters(rest.substr(0, size));
    rest.remove_prefix(size);
  }
  return out;
}

std::string take(char *text) {
  std::string out = text ? text : "";
  free(text);
  return out;
}

/// A function has no parameters here, as in the debug information. The rest has all that LLVM says, such as `vtable for Shape`.
std::string readCpp(const std::string &name) {
  llvm::ItaniumPartialDemangler parts;
  if (parts.partialDemangle(name.c_str())) return "";
  return take(parts.isFunction() ? parts.getFunctionName(nullptr, nullptr) : parts.finishDemangle(nullptr, nullptr));
}

/// Empty: it is not such a name.
std::string readName(string_view name) {
  if (name.substr(0, 2) == "_R") {
    size_t end = suffixOf(name);
    std::string found = take(llvm::rustDemangle(name.substr(0, end)));
    return found.empty() ? "" : found.append(name.substr(end));
  }
  if (name.substr(0, 2) != "_Z") return "";
  size_t end = suffixOf(name);
  string_view own = name.substr(0, end);
  std::string found = own.substr(0, 3) == "_ZN" && isOldRust(own) ? readOldRust(own) : "";
  if (found.empty()) found = readCpp(std::string(own));
  return found.empty() || found.size() > LONGEST ? "" : found.append(name.substr(end));
}

/// The class or namespace of a function, a mark, and its parameters, with a line between them. The mark says how the name proves
/// that the function has an object: `c` for a constructor or a destructor, `q` for `const` and others at the end of a method.
/// Empty: it is not a function of C++, or it is a copy that the compiler can have changed.
std::string readPrototype(const std::string &name) {
  std::string own = name.substr(0, name.find('@'));
  llvm::ItaniumPartialDemangler parts;
  if (own.compare(0, 2, "_Z") != 0 || suffixOf(own) != own.size() || isOldRust(own) || parts.partialDemangle(own.c_str()) || !parts.isFunction()) return "";
  std::string found = take(parts.getFunctionDeclContextName(nullptr, nullptr));
  found += parts.isCtorOrDtor() ? "\nc\n" : parts.hasFunctionQualifiers() ? "\nq\n" : "\n\n";
  found += take(parts.getFunctionParameters(nullptr, nullptr));
  return found.size() > LONGEST ? "" : found;
}

std::string output;

} // namespace

/// Each name ends with a zero, and so does each answer. An empty answer: the name is not of C++ or Rust.
const char *readAll(const char *names, size_t size, std::string (*read)(const std::string &)) {
  output.clear();
  for (const char *end = names + size; names < end; names += strlen(names) + 1) {
    output += read(names);
    output += '\0';
  }
  return output.data();
}

extern "C" const char *read_names(const char *names, size_t size) {
  return readAll(names, size, [](const std::string &name) { return readName(name); });
}

extern "C" const char *read_prototypes(const char *names, size_t size) { return readAll(names, size, readPrototype); }

extern "C" size_t answer_size() { return output.size(); }
