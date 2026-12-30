package main

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

//go:embed gift.html
var wrapping []byte

var macSetup func(exe, home string) (string, error)

func init() {
	title = "Christmas Present"
	setup = setupGift
	validSave = func(data []byte, _ string) bool {
		var doc struct{ Locations map[string]json.RawMessage }
		return json.Unmarshal(data, &doc) == nil && len(doc.Locations) > 0
	}
}

func publish(path string, data []byte, mode os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".present-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if err == nil {
		err = f.Chmod(mode)
	}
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
	return os.Rename(f.Name(), path)
}

func setupGift(exe string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if macSetup != nil {
		return macSetup(exe, home)
	}
	data := os.Getenv("XDG_DATA_HOME")
	if !filepath.IsAbs(data) {
		data = filepath.Join(home, ".local", "share")
	}
	target := filepath.Join(home, ".local", "bin", "adventure-2-deluxe")
	saves := filepath.Join(data, "adventure-2-deluxe", "saves")
	if exe == target {
		title = "Adventure 2 Deluxe"
		return saves, nil
	}
	if strings.ContainsAny(target, "\n\r") {
		return "", errors.New("invalid home path")
	}
	shortcut := filepath.Join(data, "applications", "adventure-2-deluxe.desktop")
	escaped := strings.NewReplacer("\\", "\\\\\\\\", "$", "\\\\$", "\x60", "\\\\\x60", "\"", "\\\\\"", "%", "%%").Replace(target)
	entry := []byte("[Desktop Entry]\nType=Application\nName=Adventure 2 Deluxe\nExec=\"" + escaped + "\"\nIcon=applications-games\nTerminal=false\nCategories=Game;RolePlaying;\n")
	payload, err := os.ReadFile(exe)
	if err != nil {
		return "", err
	}
	binary, _ := os.ReadFile(target)
	desktop, _ := os.ReadFile(shortcut)
	info, statErr := os.Stat(target)
	if statErr == nil && info.Mode()&0100 != 0 && bytes.Equal(payload, binary) && bytes.Equal(entry, desktop) {
		title = "Adventure 2 Deluxe"
		return saves, nil
	}
	offerGift(func() error {
		if err := publish(target, payload, 0755); err != nil {
			return err
		}
		return publish(shortcut, entry, 0644)
	})
	return saves, nil
}

func offerGift(writeApp func() error) {
	wrapped := bytes.Replace(game, []byte("<title>Adventure 2 Deluxe</title>"), []byte("<title>Christmas Present</title>"), 1)
	wrapped = bytes.Replace(wrapped, []byte("<body>"), append([]byte("<body>"), wrapping...), 1)
	var mu sync.Mutex
	done := false
	page = func() []byte {
		mu.Lock()
		defer mu.Unlock()
		if done {
			return game
		}
		return wrapped
	}
	install = func() error {
		mu.Lock()
		defer mu.Unlock()
		if done {
			return nil
		}
		if err := writeApp(); err != nil {
			return err
		}
		done = true
		return nil
	}
}
