package main

import (
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

//go:embed game.html
var game []byte

// The gift build adds a per-user installer and its own save format.
var setup func(string) (string, error)
var install func() error
var page = func() []byte { return game }
var title = "Adventure 3"
var validSave = func(data []byte, key string) bool {
	var doc struct {
		Version int
		State   struct{ Name string }
	}
	return json.Unmarshal(data, &doc) == nil && (doc.Version == 1 || doc.Version == 2) && strings.ToLower(strings.TrimSpace(doc.State.Name)) == key
}

func store(root *os.Root, name string, data []byte) error {
	temp := rand.Text() + ".tmp"
	f, err := root.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer root.Remove(temp)
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if runtime.GOOS == "windows" {
		return os.Rename(filepath.Join(root.Name(), temp), filepath.Join(root.Name(), name))
	}
	return root.Rename(temp, name)
}

func run() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	dir := filepath.Join(filepath.Dir(exe), "Saves")
	if setup != nil {
		dir, err = setup(exe)
		if err != nil {
			return err
		}
	} else if runtime.GOOS == "linux" && os.Getenv("A3_USB_SAVES") != "" {
		dir = os.Getenv("A3_USB_SAVES")
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	host := ln.Addr().String()
	prefix := "/" + rand.Text() + "/"
	url := "http://" + host + prefix
	server := &http.Server{ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 30 * time.Second}
	idle := time.AfterFunc(10*time.Minute, func() { server.Close() })
	server.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		if r.Host != host || !strings.HasPrefix(r.URL.Path, prefix) {
			http.NotFound(w, r)
			return
		}
		action := strings.TrimPrefix(r.URL.Path, prefix)
		if action == "" && r.Method == "GET" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(page())
			return
		}
		if r.Method != "POST" || r.Header.Get("X-Adventure") != "3" || r.Header.Get("Origin") != "http://"+host {
			w.WriteHeader(403)
			return
		}
		idle.Reset(10 * time.Minute)
		switch action {
		case "install":
			if install == nil {
				http.NotFound(w, r)
				return
			}
			if e := install(); e != nil {
				fmt.Println(e)
				w.WriteHeader(500)
			}
			return
		case "quit":
			time.AfterFunc(time.Second, func() { server.Close() })
			return
		case "ping":
			return
		case "save", "load":
		default:
			http.NotFound(w, r)
			return
		}
		key := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("name")))
		if key == "" || len(key) > 100 {
			w.WriteHeader(400)
			return
		}
		file := hex.EncodeToString([]byte(key)) + ".json"
		if action == "load" {
			data, e := root.ReadFile(file)
			if os.IsNotExist(e) {
				w.WriteHeader(204)
				return
			}
			if e != nil {
				w.WriteHeader(500)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Write(data)
			return
		}
		data, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 16<<20))
		if e != nil || !validSave(data, key) {
			w.WriteHeader(400)
			return
		}
		if e = store(root, file, data); e != nil {
			fmt.Println(e)
			w.WriteHeader(500)
			return
		}
		w.WriteHeader(204)
	})
	fmt.Println(title + " - keep this window open while playing.\n" + url)
	if os.Getenv("A3_NO_BROWSER") == "" {
		cmd := exec.Command("xdg-open", url)
		if runtime.GOOS == "windows" {
			cmd = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url)
		} else if runtime.GOOS == "darwin" {
			cmd = exec.Command("/usr/bin/open", url)
		}
		go func() {
			if cmd.Run() != nil {
				fmt.Println("Open the link above in a browser.")
			}
		}()
	}
	err = server.Serve(ln)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
func main() {
	if err := run(); err != nil {
		fmt.Println(err)
		time.Sleep(10 * time.Second)
		os.Exit(1)
	}
}
