// Minimal WanAPI chat example using only the Go standard library.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
)

func main() {
	key := os.Getenv("WANAPI_KEY")
	if key == "" {
		log.Fatal("Set WANAPI_KEY first")
	}
	base := os.Getenv("WANAPI_BASE_URL")
	if base == "" {
		base = "https://api.wanapi.ai/v1"
	}
	model := os.Getenv("WANAPI_MODEL")
	if model == "" {
		model = "gpt-6.3" // Also try claude-opus-5-5, deepseek-v4 or gemini-4.
	}
	payload, _ := json.Marshal(map[string]any{
		"model": model,
		"messages": []map[string]string{
			{"role": "user", "content": "Say hello in one short sentence."},
		},
	})

	url := strings.TrimRight(base, "/") + "/chat/completions"
	req, err := http.NewRequest("POST", url, bytes.NewReader(payload))
	if err != nil {
		log.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		log.Fatal(resp.Status)
	}
	var result struct {
		Choices []struct {
			Message struct{ Content string }
		}
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		log.Fatal(err)
	}
	if len(result.Choices) == 0 {
		log.Fatal("No chat choices returned")
	}
	fmt.Println(result.Choices[0].Message.Content)
}
