#ifndef JSON_WIRE_H
#define JSON_WIRE_H

#include <stdbool.h>
#include <stddef.h>
#include <string.h>

/* Validate Unicode scalar values and return the size of one UTF-8 character. */
static inline size_t json_utf8_size(const unsigned char *p)
{
    unsigned c = *p;
    if (c < 0x80) return c ? 1 : 0;
    size_t n = c >= 0xc2 && c <= 0xdf ? 2 :
               c >= 0xe0 && c <= 0xef ? 3 :
               c >= 0xf0 && c <= 0xf4 ? 4 : 0;
    for (size_t i = 1; i < n; ++i)
        if (p[i] < 0x80 || p[i] > 0xbf) return 0;
    if ((c == 0xe0 && p[1] < 0xa0) || (c == 0xed && p[1] >= 0xa0) ||
        (c == 0xf0 && p[1] < 0x90) || (c == 0xf4 && p[1] >= 0x90))
        return 0;
    return n;
}

/* Escape string contents, excluding enclosing quotes. */
static inline bool json_escape(const char *input, char *out, size_t cap)
{
    static const char hex[] = "0123456789abcdef";
    const unsigned char *p = (const unsigned char *)input;
    size_t used = 0;
    while (*p) {
        unsigned c = *p;
        size_t n = json_utf8_size(p);
        if (!n) return false;
        size_t size = c < 0x20 ? 6 : c == '"' || c == '\\' ? 2 : n;
        if (used + size >= cap) return false;
        if (c < 0x20) {
            memcpy(out + used, "\\u00", 4);
            out[used + 4] = hex[c >> 4];
            out[used + 5] = hex[c & 15];
        } else if (size == 2 && n == 1) {
            out[used] = '\\';
            out[used + 1] = (char)c;
        } else {
            memcpy(out + used, p, n);
        }
        used += size;
        p += n;
    }
    if (used >= cap) return false;
    out[used] = '\0';
    return true;
}

static inline void json_space(const unsigned char **p)
{
    while (**p == ' ' || **p == '\t' || **p == '\r' || **p == '\n') ++*p;
}

static inline bool json_digit(unsigned char c)
{
    return c >= '0' && c <= '9';
}

static inline bool json_wire_string(const unsigned char **p)
{
    if (**p != '"') return false;
    ++*p;
    while (**p != '"') {
        if (**p < 0x20) return false;
        if (**p != '\\') {
            size_t n = json_utf8_size(*p);
            if (!n) return false;
            *p += n;
            continue;
        }
        ++*p;
        if (**p == 'u') {
            for (int i = 0; i < 4; ++i) {
                unsigned c = *++*p;
                if (!json_digit(c) && !(c >= 'a' && c <= 'f') &&
                    !(c >= 'A' && c <= 'F')) return false;
            }
        } else if (!**p || !strchr("\"\\/bfnrt", **p)) {
            return false;
        }
        ++*p;
    }
    ++*p;
    return true;
}

static inline bool json_wire_value(const unsigned char **p, unsigned depth)
{
    if (depth > 32) return false;
    json_space(p);
    if (**p == '"') return json_wire_string(p);
    if (**p == '{' || **p == '[') {
        bool object = *(*p)++ == '{';
        unsigned end = object ? '}' : ']';
        json_space(p);
        if (**p != end) {
            for (;;) {
                if (object) {
                    json_space(p);
                    if (!json_wire_string(p)) return false;
                    json_space(p);
                    if (**p != ':') return false;
                    ++*p;
                }
                if (!json_wire_value(p, depth + 1)) return false;
                json_space(p);
                if (**p != ',') break;
                ++*p;
            }
        }
        if (**p != end) return false;
        ++*p;
        return true;
    }
    const char *literal = **p == 't' ? "true" : **p == 'f' ? "false" :
                          **p == 'n' ? "null" : NULL;
    if (literal) {
        size_t n = strlen(literal);
        if (strncmp((const char *)*p, literal, n) != 0) return false;
        *p += n;
        return true;
    }
    if (**p == '-') ++*p;
    if (!json_digit(**p)) return false;
    if (**p == '0') ++*p;
    else while (json_digit(**p)) ++*p;
    if (**p == '.') {
        ++*p;
        if (!json_digit(**p)) return false;
        while (json_digit(**p)) ++*p;
    }
    if (**p == 'e' || **p == 'E') {
        ++*p;
        if (**p == '+' || **p == '-') ++*p;
        if (!json_digit(**p)) return false;
        while (json_digit(**p)) ++*p;
    }
    return true;
}

static inline bool json_wire_object(const char *input)
{
    const unsigned char *p = (const unsigned char *)input;
    json_space(&p);
    if (*p != '{' || !json_wire_value(&p, 0)) return false;
    json_space(&p);
    return *p == '\0';
}

#endif
