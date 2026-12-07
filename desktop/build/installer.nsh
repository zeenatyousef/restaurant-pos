; Start Restaurant POS automatically when the Windows user logs in.
!macro customInstall
  CreateShortCut "$SMSTARTUP\Restaurant POS.lnk" "$INSTDIR\Restaurant POS.exe"
!macroend

!macro customUnInstall
  Delete "$SMSTARTUP\Restaurant POS.lnk"
!macroend
