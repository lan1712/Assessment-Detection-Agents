def is_palindrome_alnum(text: str) -> bool:
    filtered = [ch.lower() for ch in text if ch.isalnum()]
    return filtered == filtered[::-1]


if __name__ == "__main__":
    print(int(is_palindrome_alnum("A man, a plan, a canal: Panama")))
