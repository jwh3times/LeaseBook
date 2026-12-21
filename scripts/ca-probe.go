// A static probe for both the chiseled runtime and the migration image.
// Run with the image's default user and no certificate volume.
package main

import "os"

func main() {
	if os.Geteuid() == 0 {
		os.Exit(1)
	}
	pem, err := os.ReadFile("/app/certs/supabase-root-2021.crt")
	if err != nil {
		os.Exit(1)
	}
	if _, err := os.Stdout.Write(pem); err != nil {
		os.Exit(1)
	}
}
