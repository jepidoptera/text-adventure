package main

import (
	"bytes"
	_ "embed"
	"os"
	"path/filepath"
)

//go:embed Game.plist
var gameInfo []byte

//go:embed game.icns
var gameIcon []byte

func init() { macSetup = setupMac }

func setupMac(exe, home string) (string, error) {
	const name = "Adventure 2 Deluxe"
	saves := filepath.Join(home, "Library", "Application Support", name, "Saves")
	// Finder can move or translocate an app. Use distinct executable names.
	if filepath.Base(exe) == "Adventure2" {
		title = name
		return saves, nil
	}
	contents := filepath.Join(home, "Applications", name+".app", "Contents")
	target := filepath.Join(contents, "MacOS", "Adventure2")
	plist := filepath.Join(contents, "Info.plist")
	icon := filepath.Join(contents, "Resources", "Game.icns")
	payload, err := os.ReadFile(exe)
	if err != nil {
		return "", err
	}
	matches := func(path string, data []byte) bool {
		got, err := os.ReadFile(path)
		return err == nil && bytes.Equal(data, got)
	}
	info, err := os.Stat(target)
	if err == nil && info.Mode()&0100 != 0 && matches(target, payload) && matches(plist, gameInfo) && matches(icon, gameIcon) {
		title = name
		return saves, nil
	}
	offerGift(func() error {
		if err := publish(icon, gameIcon, 0644); err != nil {
			return err
		}
		if err := publish(target, payload, 0755); err != nil {
			return err
		}
		return publish(plist, gameInfo, 0644)
	})
	return saves, nil
}
