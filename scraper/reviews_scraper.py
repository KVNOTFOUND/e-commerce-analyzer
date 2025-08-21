import sys
import json
import requests
from bs4 import BeautifulSoup

def scrape_reviews(url):
    """Scrapes review text from a given Amazon product URL."""
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
    }
    
    reviews = []
    try:
        print("Fetching URL:", url, file=sys.stderr)
        response = requests.get(url, headers=headers)
        if response.status_code == 200:
            soup = BeautifulSoup(response.content, 'html.parser')
            # New, more general selector for Amazon review bodies.
            review_elements = soup.find_all('div', {'class': 'review-text-content'})
            for review in review_elements:
                reviews.append(review.get_text(strip=True))
        else:
            return {"error": f"Failed to retrieve page, status code: {response.status_code}"}
    except requests.exceptions.RequestException as e:
        return {"error": f"An error occurred: {e}"}

    return {"reviews": reviews}

if __name__ == '__main__':
    if len(sys.argv) > 1:
        product_url = sys.argv[1]
        scraped_data = scrape_reviews(product_url)
        print(json.dumps(scraped_data))
    else:
        print(json.dumps({"error": "No URL provided."}))