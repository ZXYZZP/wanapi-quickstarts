// Minimal WanAPI chat example (raw HTTP, OpenAI-compatible, stdlib only).
// Run:
//   export WANAPI_KEY=sk-...
//   go run main.go
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
)

func main() {
	payload, _ := json.Marshal(map[string]any{
		"model": "gpt-5.5", // any id from https://wanapi.ai/model
		"messages": []map[string]string{
			{"role": "user", "content": "Say hello in one short sentence."},
		},
	})

	req, _ := http.NewRequest("POST", "https://api.wanapis.com/v1/chat/completions", bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer "+os.Getenv("WANAPI_KEY"))
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	raw, _ := io.ReadAll(resp.Body)
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(raw, &parsed) == nil && len(parsed.Choices) > 0 {
		fmt.Println(parsed.Choices[0].Message.Content)
		return
	}
	fmt.Println(string(raw))
}
