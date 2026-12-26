import unittest

from textstats import word_count, sentence_count, average_word_length, top_words


class WordCount(unittest.TestCase):
    def test_simple(self):
        self.assertEqual(word_count("one two three"), 3)

    def test_empty(self):
        self.assertEqual(word_count(""), 0)

    def test_apostrophe(self):
        self.assertEqual(word_count("don't stop"), 2)


class SentenceCount(unittest.TestCase):
    def test_two_sentences(self):
        self.assertEqual(sentence_count("Hi there. How are you?"), 2)

    def test_trailing_punctuation(self):
        self.assertEqual(sentence_count("Wait... what?! No."), 3)

    def test_empty(self):
        self.assertEqual(sentence_count("   "), 0)


class AverageAndTop(unittest.TestCase):
    def test_average(self):
        self.assertEqual(average_word_length("ab abcd"), 3.0)

    def test_top_words(self):
        self.assertEqual(top_words("b a b c a b", n=2), ["b", "a"])


if __name__ == "__main__":
    unittest.main()
