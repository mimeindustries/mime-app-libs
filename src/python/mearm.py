from _mearm import send as _send


class Mearm:
    def __init__(self):
        print("New Mearm")

    def openGrip(self):
        return self.__send('openGrip')

    def closeGrip(self):
        return self.__send('closeGrip')

    # The angles are in degrees
    def moveBaseTo(self, angle):
        return self.__send('moveBaseTo', angle)

    def moveRightTo(self, angle):
        return self.__send('moveRightTo', angle)

    def moveLeftTo(self, angle):
        return self.__send('moveLeftTo', angle)

    def moveGripTo(self, angle):
        return self.__send('moveGripTo', angle)

    # Waits until MeArm has finished, and returns the reply if there is one
    def __send(self, cmd, arg=None):
        msg = {'cmd': cmd}
        if arg is not None:
            msg['arg'] = arg if isinstance(arg, list) else str(arg)
        return _send(msg)
